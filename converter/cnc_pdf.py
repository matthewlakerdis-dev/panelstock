import io
import math
import re
import subprocess
import shutil
import unicodedata
from bisect import bisect_left, bisect_right

import pdfplumber

DEFAULT_CUT_EDGE_ALLOWANCE_MM = 10
DEFAULT_MINIMUM_OFFCUT_SIZE_MM = 1


def _label(text, start, end):
    match = re.search(start + r"\s*:?\s*(.*?)\s*(?=" + end + r")", text, re.I | re.S)
    return re.sub(r"\s+", " ", match.group(1)).strip() if match else ""


def _number(text, pattern, default=0):
    match = re.search(pattern, text, re.I)
    return float(match.group(1)) if match else default


def _row_value(words, label, max_x=None):
    anchors = [word for word in words if word["text"].upper() == label.upper()]
    if not anchors:
        return ""
    anchor = anchors[0]
    centre = (anchor["top"] + anchor["bottom"]) / 2
    values = [word for word in words if word["x0"] > anchor["x1"] + 8 and abs((word["top"] + word["bottom"]) / 2 - centre) < 10 and (max_x is None or word["x1"] < max_x)]
    return " ".join(word["text"] for word in sorted(values, key=lambda word: word["x0"])).strip()


def _sheet_rects(page, sheet_width=0, sheet_height=0):
    # Portrait offcuts can be narrower than a quarter of the PDF page.
    rectangles = [r for r in page.rects if r.get("stroke")
                  and all(math.isfinite(r[axis]) and r[axis] > 0 for axis in ("width", "height"))]
    normal = [r for r in rectangles if r["width"] > page.width * .15 and r["height"] > page.height * .15]
    if normal or not all(math.isfinite(value) and value > 0 for value in (sheet_width, sheet_height)):
        return normal
    # A thin offcut can be shorter than the page-height threshold. Accept it
    # only when one axis is substantial and the printed stock size proves its
    # aspect ratio; the existing mismatch/offcut guards retain their tolerance.
    return [r for r in rectangles
            if (r["width"] > page.width * .15 or r["height"] > page.height * .15)
            and _sheet_axis_dimensions(r, sheet_width, sheet_height) is not None]


def _sheet_axis_dimensions(sheet, sheet_width, sheet_height):
    # Title blocks can keep the stock size long-side first even when the
    # drawing is rotated. Match its outline before scaling the machining;
    # independently stretching x/y would produce convincing wrong offcuts.
    if min(sheet_width, sheet_height, sheet["width"], sheet["height"]) <= 0:
        return None
    candidates = [(sheet_width, sheet_height), (sheet_height, sheet_width)]

    def distortion(dimensions):
        scales = (dimensions[0] / sheet["width"], dimensions[1] / sheet["height"])
        return max(scales) / min(scales)

    dimensions = min(candidates, key=distortion)
    # Allow PDF coordinate rounding, but reject an outline with a different
    # aspect ratio rather than generating stock with distorted dimensions.
    return dimensions if distortion(dimensions) <= 1.01 else None


def _order_value(words):
    anchors = [w for w in words if re.fullmatch(r"ORDER\s*[#:]?", w["text"], re.I)]
    if not anchors:
        return ""
    # A value such as ORDER / 25 can occur earlier in PDF reading order than
    # the smaller ORDER # label. Prefer its adjacent label punctuation, then
    # the leftmost label; never use the value's ORDER as the column anchor.
    def label_anchor(word):
        centre = (word["top"] + word["bottom"]) / 2
        marked = word["text"].rstrip().endswith(("#", ":")) or any(
            other["text"] in ("#", ":")
            and 0 <= other["x0"] - word["x1"] <= 20
            and abs((other["top"] + other["bottom"]) / 2 - centre) < 10
            for other in words)
        return (not marked, word["x0"], word["top"])

    anchor = min(anchors, key=label_anchor)
    # Wrapped values belong between the neighbouring title-block rows.
    above = [w["bottom"] for w in words if w["text"].upper() == "QTY:"]
    below = [w["top"] for w in words if w["text"].upper() == "SYSTEM:"]
    values = [w for w in words if w["x0"] > anchor["x1"] + 20
              and w["text"] not in ("#", ":")
              and w["top"] > max(above, default=anchor["top"] - 20)
              and w["bottom"] < min(below, default=anchor["bottom"] + 20)]
    rows = []
    for word in sorted(values, key=lambda w: (w["top"], w["x0"])):
        if not rows or abs(rows[-1][0]["top"] - word["top"]) > 10:
            rows.append([])
        rows[-1].append(word)
    lines = [" ".join(w["text"] for w in sorted(row, key=lambda w: w["x0"])) for row in rows]
    # Numeric order values may redundantly print ORDER on a separate line.
    # Keep leading zeroes and leave alphanumeric/batch order names intact.
    numeric_order = re.fullmatch(r"ORDER\s*(?:(?:NUMBER|NO\.?)\s*)?[#:]?\s*(\d+)", " ".join(lines), re.I)
    return numeric_order.group(1) if numeric_order else "".join(lines)


def _ocr_panel_ids(page, rect):
    if not shutil.which("tesseract"):
        return [], "Panel ID OCR is unavailable (Tesseract is not installed)"
    try:
        crop = page.crop((rect["x0"], rect["top"], rect["x1"], rect["bottom"]))
        buffer = io.BytesIO()
        crop.to_image(resolution=150).original.save(buffer, format="PNG")
        result = subprocess.run(["tesseract", "stdin", "stdout", "--psm", "11"],
                                input=buffer.getvalue(), capture_output=True, timeout=30, check=True)
        ids = re.findall(r"(?<![A-Za-z0-9])[A-Za-z]+\d+(?:[-.]\d+)+(?![A-Za-z0-9])", result.stdout.decode())
        return list(dict.fromkeys(ids)), "Panel IDs read using OCR; verify against the drawing"
    except (OSError, subprocess.SubprocessError, ValueError) as error:
        return [], "Panel ID OCR failed: " + type(error).__name__


def _occupied_rectangles(shapes, sheet, sheet_width, sheet_height):
    # A machining curve can be a whole closed panel, while a line may be one
    # side of that outline. Join touching shape boxes, then occupy the entire
    # component box: panel interiors and drilled holes are never leftovers.
    from shapely.geometry import box
    from shapely.strtree import STRtree

    scale_x, scale_y = sheet_width / sheet["width"], sheet_height / sheet["height"]
    rectangles = [(min(sheet_width, max(0, (s["x0"] - sheet["x0"]) * scale_x)),
                   min(sheet_height, max(0, (s["y0"] - sheet["y0"]) * scale_y)),
                   max(0, min(sheet_width, (s["x1"] - sheet["x0"]) * scale_x)),
                   max(0, min(sheet_height, (s["y1"] - sheet["y0"]) * scale_y))) for s in shapes]
    # PDF coordinate rounding may leave tiny gaps where outline segments meet.
    # Joining boxes within 1 mm is conservative: nearby occupied groups may
    # merge, but a panel interior cannot become a spurious leftover at a gap.
    geometry = [box(*r).buffer(.5, join_style=2) for r in rectangles]
    tree, parent = STRtree(geometry), list(range(len(rectangles)))

    def find(index):
        while parent[index] != index:
            parent[index] = parent[parent[index]]
            index = parent[index]
        return index

    for index, shape in enumerate(geometry):
        for other in tree.query(shape, predicate="intersects"):
            parent[find(int(other))] = find(index)
    groups = {}
    for index, rect in enumerate(rectangles):
        key = find(index)
        previous = groups.get(key, rect)
        groups[key] = (min(previous[0], rect[0]), min(previous[1], rect[1]),
                       max(previous[2], rect[2]), max(previous[3], rect[3]))
    return [rect for rect in groups.values() if rect[2] > rect[0] and rect[3] > rect[1]]


def _largest_free_rectangle(free, xs, ys, cut_edge_allowance, minimum_offcut_size):
    # A weighted histogram finds the largest physical rectangle, even when the
    # compressed coordinate cells have very different widths and heights.
    heights, best, best_area = [0.] * (len(xs) - 1), None, 0
    for row, cells in enumerate(free):
        depth = ys[row + 1] - ys[row]
        heights = [height + depth if available else 0 for height, available in zip(heights, cells)]
        stack = []
        for column in range(len(heights) + 1):
            height, start = heights[column] if column < len(heights) else 0, column
            while stack and stack[-1][1] > height:
                start, previous = stack.pop()
                bottom = ys[row + 1] - previous
                usable_width = math.floor(xs[column] - xs[start] - cut_edge_allowance * ((xs[start] > .000001) + (xs[column] < xs[-1] - .000001)) + .0000001)
                usable_height = math.floor(previous - cut_edge_allowance * ((bottom > .000001) + (ys[row + 1] < ys[-1] - .000001)) + .0000001)
                area = usable_width * usable_height if min(usable_width, usable_height) > 0 and min(usable_width, usable_height) >= minimum_offcut_size - .000001 else 0
                if area > best_area + .000001:
                    best_area = area
                    best = (start, column, row + 1, previous)
            if height and (not stack or stack[-1][1] < height):
                stack.append((start, height))
    if best is None:
        return None
    left, right, top, height = best
    return xs[left], ys[top] - height, xs[right], ys[top]


def _separator_cuts(page, sheet, sheet_width, sheet_height):
    """Yellow strokes are cuts through leftovers, not panel envelopes.

    Retain individual polyline segments; their combined bounding box would
    discard usable material. Unsupported curved cuts reserve their envelope
    conservatively rather than suggesting a piece across a machined stroke.
    """
    scale_x, scale_y = sheet_width / sheet["width"], sheet_height / sheet["height"]
    cuts = []

    def add(x0, y0, x1, y1):
        left, right = sorted(((x0 - sheet["x0"]) * scale_x, (x1 - sheet["x0"]) * scale_x))
        bottom, top = sorted(((y0 - sheet["y0"]) * scale_y, (y1 - sheet["y0"]) * scale_y))
        left, right = max(0, left), min(sheet_width, right)
        bottom, top = max(0, bottom), min(sheet_height, top)
        if left <= right and bottom <= top and (right > left or top > bottom):
            cuts.append((left, bottom, right, top))

    for shape in page.lines + page.curves + page.rects:
        # RGB and CMYK yellow from CAD PDF plot styles.
        if (shape.get("stroking_color") not in ((1., 1., 0.), (0., 0., 1., 0.))
                or not shape.get("stroke", True)
                or shape["x1"] < sheet["x0"] or shape["x0"] > sheet["x1"]
                or shape["y1"] < sheet["y0"] or shape["y0"] > sheet["y1"]):
            continue
        path = shape.get("path") or []
        if path and all(command[0] in ("m", "l", "h") for command in path):
            start = previous = None
            for command in path:
                if command[0] == "m":
                    start = previous = command[1]
                    continue
                point = start if command[0] == "h" else command[1]
                if previous is not None and point is not None:
                    add(previous[0], page.height - previous[1], point[0], page.height - point[1])
                previous = point
        elif shape.get("object_type") == "rect":
            x0, y0, x1, y1 = (shape[key] for key in ("x0", "y0", "x1", "y1"))
            for a, b, c, d in ((x0, y0, x1, y0), (x1, y0, x1, y1),
                               (x1, y1, x0, y1), (x0, y1, x0, y0)):
                add(a, b, c, d)
        else:
            add(*(shape[key] for key in ("x0", "y0", "x1", "y1")))
    return sorted(set(cuts))


def _offcuts(page, sheet_width, sheet_height, cut_edge_allowance=DEFAULT_CUT_EDGE_ALLOWANCE_MM, minimum_offcut_size=DEFAULT_MINIMUM_OFFCUT_SIZE_MM):
    candidates = _sheet_rects(page, sheet_width, sheet_height)
    if not candidates or not (sheet_width > 0 and sheet_height > 0):
        return []
    sheet = max(candidates, key=lambda r: r["width"] * r["height"])
    dimensions = _sheet_axis_dimensions(sheet, sheet_width, sheet_height)
    if dimensions is None:
        return []
    sheet_width, sheet_height = dimensions
    coloured = [shape for shape in page.curves + page.lines + page.rects
                if shape.get("stroking_color") in ((1.0, 0.0, 0.0), (0.0, 1.0, 0.0))
                and shape["x0"] >= sheet["x0"] - 1 and shape["x1"] <= sheet["x1"] + 1
                and shape["y0"] >= sheet["y0"] - 1 and shape["y1"] <= sheet["y1"] + 1]
    if not coloured:
        return []
    occupied = _occupied_rectangles(coloured, sheet, sheet_width, sheet_height)
    if not occupied:
        return []
    cuts = _separator_cuts(page, sheet, sheet_width, sheet_height)
    used_x, used_y = max(rect[2] for rect in occupied), max(rect[3] for rect in occupied)
    portrait = sheet_width < sheet_height
    layout = {"anchor": "bottom-left", "usedLength": math.ceil((used_y if portrait else used_x) - .0000001),
              "usedWidth": math.ceil((used_x if portrait else used_y) - .0000001)}
    if cuts:
        layout["cutLines"] = [[bottom, left, top, right] if portrait else list(cut)
                              for cut in cuts for left, bottom, right, top in [cut]]
    xs = sorted({0, sheet_width, *(coordinate for rect in occupied + cuts for coordinate in (rect[0], rect[2]))})
    ys = sorted({0, sheet_height, *(coordinate for rect in occupied + cuts for coordinate in (rect[1], rect[3]))})
    if len(xs) * len(ys) > 65536:
        # Dense/fragmented PDFs still get safe exterior leftovers without
        # allocating an unbounded grid or treating small panel details as gaps.
        # Include separators in the conservative envelope too: even the bounded
        # fallback must never propose one piece across a drawn cut.
        occupied = [(min(r[0] for r in occupied + cuts), min(r[1] for r in occupied + cuts),
                     max(r[2] for r in occupied + cuts), max(r[3] for r in occupied + cuts))]
        cuts = []
        xs = sorted({0, sheet_width, occupied[0][0], occupied[0][2]})
        ys = sorted({0, sheet_height, occupied[0][1], occupied[0][3]})
    # Duplicate a cut coordinate to create a zero-width blocked grid cell.
    # The histogram cannot span that wall, yet no arbitrary kerf or rounding
    # error is added to the existing cut-edge allowance.
    xs = sorted(xs + list({left for left, bottom, right, top in cuts if left == right}))
    ys = sorted(ys + list({bottom for left, bottom, right, top in cuts if bottom == top}))
    free = [[True] * (len(xs) - 1) for _ in range(len(ys) - 1)]

    def remove(rect):
        left, bottom, right, top = rect
        first = bisect_left(xs, left) if left == right else bisect_right(xs, left) - 1
        last = bisect_right(xs, right) - 1 if left == right else bisect_left(xs, right)
        start = bisect_left(ys, bottom) if bottom == top else bisect_right(ys, bottom) - 1
        end = bisect_right(ys, top) - 1 if bottom == top else bisect_left(ys, top)
        for row in range(start, end):
            free[row][first:last] = [False] * (last - first)

    for rect in occupied + cuts:
        remove(rect)
    proposals = []
    for _ in range(80):
        rect = _largest_free_rectangle(free, xs, ys, cut_edge_allowance, minimum_offcut_size)
        if rect is None or len(proposals) == 20:
            break
        # Snap histogram arithmetic back to compressed grid coordinates.
        rect = tuple(min(values, key=lambda value: abs(value - coordinate))
                     for coordinate, values in zip(rect, (xs, ys, xs, ys)))
        remove(rect)
        left, bottom, right, top = rect
        cut_edges = [edge for edge, cut in (("left", left > .000001), ("right", right < sheet_width - .000001),
                                            ("bottom", bottom > .000001), ("top", top < sheet_height - .000001)) if cut]
        left += cut_edge_allowance if "left" in cut_edges else 0
        right -= cut_edge_allowance if "right" in cut_edges else 0
        bottom += cut_edge_allowance if "bottom" in cut_edges else 0
        top -= cut_edge_allowance if "top" in cut_edges else 0
        # Round inward, so numeric formatting cannot expand a proposed piece.
        left, bottom = math.ceil((left - .0000001) * 1000) / 1000, math.ceil((bottom - .0000001) * 1000) / 1000
        right, top = math.floor((right + .0000001) * 1000) / 1000, math.floor((top + .0000001) * 1000) / 1000
        # Stock sizes use whole millimetres. Floor the usable sides and use the
        # same sides for geometry, so a rounded size never extends into a cut.
        width, height = math.floor(right - left + .0000001), math.floor(top - bottom + .0000001)
        if min(width, height) <= 0 or min(width, height) < minimum_offcut_size:
            continue
        if portrait:
            left, bottom, width, height = bottom, left, height, width
            sides = {"left": "bottom", "right": "top", "bottom": "left", "top": "right"}
            cut_edges = [sides[edge] for edge in cut_edges]
        edge = {"right": "left", "left": "right", "top": "bottom", "bottom": "top"}.get(cut_edges[0], "internal") if len(cut_edges) == 1 else "internal"
        # Preserve the parent sheet's axes, including a short end remnant:
        # its length can be shorter than its width without swapping sheet axes.
        proposals.append({"length": width, "width": height, "edge": edge,
                          "rectangle": {"x": left, "y": bottom, "width": width, "height": height},
                          "cutEdges": cut_edges, "cutEdgeAllowance": cut_edge_allowance,
                          "minimumOffcutSize": minimum_offcut_size, "layout": layout, "confidence": "high"})
    return sorted(proposals, key=lambda proposal: proposal["length"] * proposal["width"], reverse=True)


def _offcut(page, sheet_width, sheet_height, cut_edge_allowance=DEFAULT_CUT_EDGE_ALLOWANCE_MM, minimum_offcut_size=DEFAULT_MINIMUM_OFFCUT_SIZE_MM):
    # Legacy callers retain their single-proposal shape. The PDF response also
    # exposes the complete proposedOffcuts list for current clients.
    proposals = _offcuts(page, sheet_width, sheet_height, cut_edge_allowance, minimum_offcut_size)
    return {key: value for key, value in proposals[0].items() if key not in ("rectangle", "cutEdges")} if proposals else None


# Numeric sheet labels remain supported, alongside fabrication IDs such as
# C3F-49, BS-2, A73-219, Z3-30a and their EP-L / EP-R end panels.
# Edge codes and units are not panel IDs.
_PANEL_ID = re.compile(r"(?:[A-Za-z][A-Za-z0-9]*(?:[.-][A-Za-z0-9]+)*|\d+(?:[.-]\d+)?)(?: EP-[LRBT])?", re.I)
_PANEL_END = re.compile(r"EP-[LRBT]", re.I)


def _word_text(word):
    text = word["text"].strip()
    chars = word.get("chars") or []
    if chars:
        matrix = chars[0].get("matrix")
        # pdfplumber's default spatial ordering reads bottom-to-top CAD text
        # backwards. A positive vertical baseline identifies that orientation;
        # clockwise labels already read top-to-bottom and must stay unchanged.
        if matrix and ((not word.get("upright", True) and matrix[1] > 0)
                       or (word.get("upright", True) and matrix[0] < 0)):
            text = text[::-1]
    return re.sub(r"\s+", " ", text)


def _panel_id(word):
    text = _word_text(word)
    if not _PANEL_ID.fullmatch(text) or not any(char.isdigit() for char in text):
        return ""
    return text


def _word_baseline(word):
    chars = word.get("chars") or []
    matrix = chars[0].get("matrix") if chars else None
    if not matrix or not math.hypot(matrix[0], matrix[1]):
        return None
    scale = math.hypot(matrix[0], matrix[1])
    dx, dy = matrix[0] / scale, matrix[1] / scale
    # Project glyph bounds onto the actual writing direction. This works for
    # clockwise, anticlockwise and upside-down labels without guessing from IDs.
    corners = [(char[x], char[y]) for char in chars
               for x in ("x0", "x1") for y in ("y0", "y1")]
    along = [x * dx + y * dy for x, y in corners]
    across = [-x * dy + y * dx for x, y in corners]
    return (dx, dy, -matrix[4] * dy + matrix[5] * dx,
            min(along), max(along), max(across) - min(across))


def _offcut_annotation_words(words, baselines, notes=None):
    """Exclude dimension tokens only within a complete, aligned OFFCUT note.

    Numeric panel IDs remain valid everywhere else, even when their value is
    also printed in an offcut note. Matrix baselines preserve this distinction
    for vertical and upside-down text without using spatial row guesses.
    """
    ignored = set()
    for index, word in enumerate(words):
        if _word_text(word).upper().rstrip(":") != "OFFCUT" or baselines[index] is None:
            continue
        dx, dy, level, anchor_start, end, height = baselines[index]
        font = (word.get("chars") or [{}])[0].get("fontname")
        colour = (word.get("chars") or [{}])[0].get("non_stroking_color")
        matches = []
        following, below = [], []
        for other, baseline in enumerate(baselines):
            if other == index or baseline is None:
                continue
            ox, oy, other_level, start, other_end, other_height = baseline
            other_font = (words[other].get("chars") or [{}])[0].get("fontname")
            if (dx * ox + dy * oy > .9999
                    and abs(other_height - height) <= height * .2 and font == other_font
                    and colour == (words[other].get("chars") or [{}])[0].get("non_stroking_color")):
                if abs(other_level - level) <= .2 and start >= end - .01:
                    following.append((start, other_end, other))
                elif height * .8 <= level - other_level <= height * 1.6:
                    below.append((start, other_end, other, other_level))
        contexts = [(following, end, False)]
        # Narrow stock remnants wrap the complete size onto a centred second
        # line. Font, writing direction, line spacing and centre must all match.
        for start, _, other, other_level in below:
            if re.match(r"[+-]?\d", _word_text(words[other])):
                row = [(s, e, i) for s, e, i, y in below if abs(y - other_level) <= .2 and s >= start - .01]
                contexts.append((row, start, True))
        for following, cursor, wrapped in contexts:
            selected, text = [], []
            sequence_start = min((item[0] for item in following), default=cursor)
            for start, other_end, other in sorted(following)[:3]:
                if not -.01 <= start - cursor <= max(4., height * 2):
                    break
                selected.append(other)
                text.append(_word_text(words[other]))
                cursor = other_end
                match = re.fullmatch(r"([+-]?\d+(?:\.\d+)?)\s*[x\u00d7]\s*([+-]?\d+(?:\.\d+)?)", " ".join(text), re.I)
                if match:
                    if not wrapped or abs((sequence_start + cursor) / 2 - (anchor_start + end) / 2) <= height * .5:
                        # Different-font text between the size tokens cannot
                        # disappear merely because it failed the style filter.
                        row_level = baselines[selected[0]][2]
                        interval_start = sequence_start if wrapped else end
                        intrusion = any(other not in selected and other != index and baseline is not None
                                        and dx * baseline[0] + dy * baseline[1] > .9999
                                        and abs(baseline[2] - row_level) <= .2
                                        and baseline[3] < cursor - .01 and baseline[4] > interval_start + .01
                                        for other, baseline in enumerate(baselines))
                        if not intrusion:
                            ignored.update(selected)
                            matches.append({"length": float(match.group(1)), "width": float(match.group(2)),
                                            "words": tuple(selected)})
                    break
        if notes is not None:
            notes.append({"anchor": index, "matches": matches})
    return ignored


def _written_offcuts(words, sheet_width, sheet_height, geometric, minimum_offcut_size):
    """Prefer complete printed sizes without guessing where a remnant lies."""
    notes = []
    _offcut_annotation_words(words, [_word_baseline(word) for word in words], notes)
    if not notes:
        return None, []
    warnings = []
    if any(not note["matches"] for note in notes):
        warnings.append("Written OFFCUT note is incomplete or not aligned; review required")
    complete = [note for note in notes if note["matches"]]
    if not complete:
        return None, warnings
    if len(complete) > 20:
        return [], warnings + ["Written OFFCUT notes exceed the 20-remnant limit; review required"]
    sizes = []
    for note in complete:
        dimensions = {(match["length"], match["width"]) for match in note["matches"]}
        if len(dimensions) != 1:
            return [], warnings + ["Written OFFCUT note contains conflicting sizes; review required"]
        sizes.append(next(iter(dimensions)))
    if (not all(math.isfinite(value) and value > 0 for value in (sheet_width, sheet_height))
            or any(not all(math.isfinite(value) and value > 0 for value in size)
                   or max(size) > max(sheet_width, sheet_height)
                   or min(size) > min(sheet_width, sheet_height) for size in sizes)):
        return [], warnings + ["Written OFFCUT size is invalid or exceeds the declared sheet; review required"]
    if sum(length * width for length, width in sizes) > sheet_width * sheet_height:
        return [], warnings + ["Written OFFCUT sizes conflict with the declared sheet area; review required"]
    if any(min(size) < minimum_offcut_size for size in sizes):
        return [], warnings + ["Written OFFCUT size is below the configured minimum; review required"]
    layouts = [proposal.get("layout") for proposal in geometric]
    layout = layouts[0] if layouts and all(value == layouts[0] for value in layouts) else None
    if not (isinstance(layout, dict) and layout.get("anchor") == "bottom-left"
            and all(isinstance(layout.get(key), (int, float)) and math.isfinite(layout[key]) and layout[key] > 0
                    for key in ("usedLength", "usedWidth"))):
        layout = None
        warnings.append("Written OFFCUT sizes have no verified machining layout; confirm the source sheet before keeping them")
    return [{"length": length, "width": width, "dimensionOrder": "sheet", "cutEdgeAllowance": 0,
             "minimumOffcutSize": minimum_offcut_size, "confidence": "written",
             **({"layout": layout} if layout is not None else {})} for length, width in sizes], warnings


def _remake_annotation_words(words, baselines):
    """Ignore shorthand only inside a complete local REMAKE/date annotation.

    A numeric ID remains an ID elsewhere, including the same value on another
    baseline. Follow the actual writing direction so rotated notes obey the
    same font, spacing and complete-row checks as upright notes.
    """
    ignored = set()
    alias = r"\d+(?:[.-]\d+)+\s+[LRBT]"
    alias_row = re.compile(alias + r"(?:\s*,\s*" + alias + r")*", re.I)
    date = re.compile(r"(?:0?[1-9]|[12]\d|3[01])[-/.](?:0?[1-9]|1[0-2])[-/.]\d{4}")
    for index, word in enumerate(words):
        if _word_text(word).upper().rstrip(":") != "REMAKE" or baselines[index] is None:
            continue
        dx, dy, level, header_start, end, height = baselines[index]
        if not math.isfinite(height) or height <= 0:
            continue
        style = (word.get("chars") or [{}])[0]
        nearby = []
        matching_style = set()
        for other, baseline in enumerate(baselines):
            if other == index or baseline is None:
                continue
            ox, oy, other_level, start, other_end, other_height = baseline
            other_style = (words[other].get("chars") or [{}])[0]
            if dx * ox + dy * oy > .9999:
                nearby.append((other_level, start, other_end, other))
                if (abs(other_height - height) <= height * .2
                        and style.get("fontname") == other_style.get("fontname")
                        and style.get("non_stroking_color") == other_style.get("non_stroking_color")):
                    matching_style.add(other)
        following = sorted((start, other_end, other) for other_level, start, other_end, other in nearby
                           if abs(other_level - level) <= .2 and -.01 <= start - end <= height * 2)
        if (not following or following[0][2] not in matching_style
                or not date.fullmatch(_word_text(words[following[0][2]]))):
            continue
        _, header_end, date_index = following[0]
        centre = (header_start + header_end) / 2
        selected, current_level = {index, date_index}, level
        for _ in range(6):
            below = [(other_level, start, other_end, other) for other_level, start, other_end, other in nearby
                     if height * .8 <= current_level - other_level <= height * 1.6
                     and start >= header_start - height * 2 and other_end <= header_end + height * 2]
            if not below:
                break
            next_level = max(item[0] for item in below)
            row = sorted((start, other_end, other) for other_level, start, other_end, other in below
                         if abs(other_level - next_level) <= .2)
            if (any(other not in matching_style for _, _, other in row)
                    or abs((row[0][0] + row[-1][1]) / 2 - centre) > height * 1.5
                    or any(not -.01 <= right[0] - left[1] <= height * 2 for left, right in zip(row, row[1:]))
                    or not alias_row.fullmatch(" ".join(_word_text(words[other]) for _, _, other in row))):
                break
            selected.update(other for _, _, other in row)
            current_level = next_level
        if len(selected) > 2:
            ignored.update(selected)
    return ignored


def _panel_ids(words, physical_copies=False):
    baselines = [_word_baseline(word) for word in words]
    annotations = _offcut_annotation_words(words, baselines) | _remake_annotation_words(words, baselines)
    panel_ids, seen = [], set()
    positions = set()
    for index, word in enumerate(words):
        if index in annotations:
            continue
        panel_id = _panel_id(word)
        baseline = baselines[index]
        if panel_id and " " not in panel_id and baseline:
            dx, dy, level, _, end, height = baseline
            neighbours = []
            for other, following in enumerate(baselines):
                if other == index or following is None:
                    continue
                ox, oy, other_level, other_start, _, other_height = following
                gap = other_start - end
                if (dx * ox + dy * oy > .9999
                        and abs(other_level - level) <= max(.2, height * .15)
                        and abs(other_height - height) <= height * .2
                        and -.01 <= gap <= height * .65):
                    neighbours.append((gap, other))
            # Only an immediately following end-panel suffix belongs to this
            # identity. Nearby labels and intervening edge codes stay separate.
            if neighbours:
                suffix = _word_text(words[min(neighbours)[1]])
                if _PANEL_END.fullmatch(suffix):
                    panel_id += " " + suffix
        if panel_id:
            # Count separate labels inside the drawn stock boundary. Duplicate
            # PDF text layers at the same location describe the same piece.
            position = (panel_id.casefold(), round(word["x0"], 1), round(word["top"], 1))
            if position in positions:
                continue
            positions.add(position)
            if physical_copies or panel_id.casefold() not in seen:
                panel_ids.append(panel_id)
                seen.add(panel_id.casefold())
    return panel_ids


def analyse_cnc_pdf(payload, cut_edge_allowance=DEFAULT_CUT_EDGE_ALLOWANCE_MM, minimum_offcut_size=DEFAULT_MINIMUM_OFFCUT_SIZE_MM):
    pages = []
    with pdfplumber.open(io.BytesIO(payload)) as document:
        for index, page in enumerate(document.pages):
            text = page.extract_text(x_tolerance=2, y_tolerance=3) or ""
            compact = unicodedata.normalize("NFKC", re.sub(r"\s+", " ", text))
            words = page.extract_words(return_chars=True)
            project = _row_value(words, "PROJECT:", page.width * .65)
            material = _row_value(words, "MATERIAL:", page.width * .65)
            finish = _row_value(words, "FINISH:", page.width * .65)
            size_text = _row_value(words, "SIZE:", page.width * .65)
            size = re.search(r"(\d+(?:\.\d+)?)\s*[Xx×]\s*(\d+(?:\.\d+)?)", size_text)
            sheet_width, sheet_height = (float(size.group(1)), float(size.group(2))) if size else (0, 0)
            order_text = _order_value(words)
            qty_text = _row_value(words, "QTY:")
            sheet_labels = [word for word in words if word["text"].upper() == "SHEET" and word["x0"] > page.width * .55]
            sheet_number = ""
            if sheet_labels:
                anchor = sheet_labels[0]
                centre = (anchor["top"] + anchor["bottom"]) / 2
                values = [word for word in words if word["x0"] > anchor["x1"] and abs((word["top"] + word["bottom"]) / 2 - centre) < 10 and re.fullmatch(r"\d+", word["text"])]
                sheet_number = values[-1]["text"] if values else ""
            sheet_rects = _sheet_rects(page, sheet_width, sheet_height)
            panel_ids = []
            panel_words = []
            physical_ids = []
            if sheet_rects:
                rect = max(sheet_rects, key=lambda r: r["width"] * r["height"])
                # Small CAD labels can sit less than the default 3 pt word gap
                # apart. Keep their glyph runs separate, then join an explicit
                # EP suffix using its writing baseline rather than proximity.
                id_words = page.dedupe_chars(tolerance=.1).extract_words(return_chars=True, x_tolerance=.1, y_tolerance=.1)
                # Retain the original sheet order when one word splits apart.
                glyph_order = {id(char): (i, j) for i, word in enumerate(words)
                               for j, char in enumerate(word.get("chars") or [])}
                id_words.sort(key=lambda word: min((glyph_order.get(id(char), (len(words), 0))
                                                   for char in word.get("chars") or []), default=(len(words), 0)))
                panel_words = [word for word in id_words
                               if rect["x0"] <= word["x0"] <= rect["x1"]
                               and rect["top"] <= word["top"] <= rect["bottom"]]
                physical_ids = _panel_ids(panel_words, physical_copies=True)
                panel_ids = _panel_ids(panel_words)
            ocr_warning = ""
            if not panel_ids and sheet_rects:
                panel_ids, ocr_warning = _ocr_panel_ids(page, rect)
            # OCR cannot establish physical placements reliably. Keep a single
            # provisional instance per detected ID and retain its review warning.
            physical_ids = physical_ids or panel_ids
            copy_counts = {}
            instances = []
            for reference in physical_ids:
                key = reference.casefold()
                copy_counts[key] = copy_counts.get(key, 0) + 1
                instances.append({"panelNumber": reference, "copyNumber": copy_counts[key]})
            sheet_area = sheet_width * sheet_height / 1_000_000
            printed_sheet_area = _number(compact, r"SHEET\s*m2\s*(\d+(?:\.\d+)?)", None)
            printed_panel_area = _number(compact, r"PANEL\s*m2\s*(\d+(?:\.\d+)?)", None)
            valid_panel_area = printed_panel_area is not None and 0 < printed_panel_area <= sheet_area
            proposed_offcuts = _offcuts(page, sheet_width, sheet_height, cut_edge_allowance, minimum_offcut_size) if size else []
            written_offcuts, written_warnings = _written_offcuts(panel_words, sheet_width, sheet_height, proposed_offcuts, minimum_offcut_size)
            if written_offcuts is not None:
                proposed_offcuts = written_offcuts
            item = {
                "page": index + 1,
                "project": project,
                "material": material,
                "finish": finish,
                "orderNumber": order_text,
                "sheetNumber": sheet_number or str(index + 1),
                "quantity": max(1, int(re.sub(r"\D", "", qty_text) or 1)),
                "sheetWidth": max(sheet_width, sheet_height),
                "sheetHeight": min(sheet_width, sheet_height),
                "sheetArea": sheet_area,
                "printedSheetArea": printed_sheet_area,
                "printedPanelArea": printed_panel_area,
                "printedWastePercent": _number(compact, r"WASTE\s*(\d+(?:\.\d+)?)\s*%", None),
                "stockType": "offcut" if size and re.search(r"\bOFFCUT\b", size_text, re.I) else "sheet",
                "panelArea": printed_panel_area if valid_panel_area else None,
                "panelIds": panel_ids,
                "panelInstances": instances,
                "proposedOffcuts": proposed_offcuts,
                "proposedOffcut": proposed_offcuts[0] if proposed_offcuts else None,
                "warnings": written_warnings,
            }
            for reference in panel_ids:
                count = copy_counts.get(reference.casefold(), 1)
                if count > 1:
                    item["warnings"].append(f"{reference}: {count} separate panel labels detected. Verify these are physical copies; each copy has its own fabrication area.")
            if ocr_warning: item["warnings"].append(ocr_warning)
            if size and sheet_rects and _sheet_axis_dimensions(rect, sheet_width, sheet_height) is None:
                item["warnings"].append("Drawn sheet proportions do not match the printed sheet size; off-cut detection skipped")
            if printed_sheet_area is None or abs(printed_sheet_area - sheet_area) > .01:
                item["warnings"].append("Printed sheet area is missing or inconsistent with sheet dimensions")
            if not valid_panel_area:
                item["warnings"].append("Printed panel area is missing, zero or exceeds the sheet area; review required")
            if item["printedWastePercent"] is None or not valid_panel_area or abs(item["printedWastePercent"] - (1 - printed_panel_area / sheet_area) * 100) > 1:
                item["warnings"].append("Printed waste percentage is missing or inconsistent; review required")
            if not size: item["warnings"].append("Sheet size was not detected")
            if not item["orderNumber"]: item["warnings"].append("Order number was not detected")
            if not panel_ids: item["warnings"].append("Panel IDs were not detected")
            if not item["proposedOffcut"]: item["warnings"].append("Off-cut geometry could not be estimated")
            pages.append(item)
    return {"pages": pages}

