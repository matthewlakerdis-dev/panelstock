"""Numeric order prefixes and full multi-segment panel IDs in CNC imports."""
import unittest

from cnc_pdf import _order_value, analyse_cnc_pdf


def word(text, x, top, width=None, height=12):
    return {"text": text, "x0": x, "x1": x + (width or len(text) * 6),
            "top": top, "bottom": top + height}


def order_words(lines, *, marker="#", value_first=True):
    label = word("ORDER", 580, 140, 48)
    values = [word(text, 680, 120 + i * 28, height=24) for i, text in enumerate(lines)]
    labels = [word("QTY:", 610, 90), label, word(marker, 634, 140), word("SYSTEM:", 580, 190)]
    return values + labels if value_first else labels + values


def cnc_pdf(order_lines, sheet_ids):
    """Build real PDF pages using only ASCII objects and standard Helvetica."""
    streams = []
    for number, ids in enumerate(sheet_ids, 1):
        commands = []

        def text(x, y, value, size=12):
            escaped = value.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
            commands.append(f"0 0 0 rg BT /F1 {size} Tf 1 0 0 1 {x} {y} Tm ({escaped}) Tj ET")

        for label, value, y in (("PROJECT:", "SAMPLE PROJECT", 555),
                                ("MATERIAL:", "ALPOLIC 4mm NC", 525),
                                ("FINISH:", "CHAMPAGNE MET", 475),
                                ("SIZE:", "4000 x 1270 FULL SHEET", 435)):
            text(20, y, label)
            text(150, y, value)
        text(580, 555, "SHEET #")
        text(730, 555, str(number))
        text(610, 525, "QTY:")
        text(730, 525, "1")
        text(580, 475, "ORDER")
        text(632, 475, "#")
        text(580, 435, "SYSTEM:")
        text(700, 435, "Z TAGS")
        # Larger wrapped value starts above the label, reproducing reading
        # order where its ORDER token is returned before the label's token.
        for index, value in enumerate(order_lines):
            text(680, 495 - index * 30, value, 24)
        commands.append("0 0 0 RG 100 200 400 127 re S")
        cell_width = min(110, 380 / len(ids))
        for index, panel in enumerate(ids):
            x = 110 + index * cell_width
            commands.append(f"1 0 0 RG {x} 210 {cell_width - 15} 75 re S")
            text(x + 6, 245, panel, 8 if len(ids) > 3 else 10)
        text(20, 100, "SHEET m2 5.08 PANEL m2 2.28 WASTE 55.12%")
        streams.append("\n".join(commands).encode("ascii"))

    kids = " ".join(f"{4 + 2 * index} 0 R" for index in range(len(streams)))
    objects = [b"<< /Type /Catalog /Pages 2 0 R >>",
               f"<< /Type /Pages /Kids [{kids}] /Count {len(streams)} >>".encode("ascii"),
               b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"]
    for index, stream in enumerate(streams):
        objects.append(("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 840 600] "
                        "/Resources << /Font << /F1 3 0 R >> >> "
                        f"/Contents {5 + 2 * index} 0 R >>").encode("ascii"))
        objects.append(b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream")
    pdf, offsets = bytearray(b"%PDF-1.4\n"), []
    for index, obj in enumerate(objects, 1):
        offsets.append(len(pdf))
        pdf.extend(b"%d 0 obj\n" % index + obj + b"\nendobj\n")
    xref, size = len(pdf), len(objects) + 1
    pdf.extend(b"xref\n0 %d\n0000000000 65535 f \n" % size)
    for offset in offsets:
        pdf.extend(b"%010d 00000 n \n" % offset)
    pdf.extend(b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (size, xref))
    return bytes(pdf)


class CncOrderIdsTest(unittest.TestCase):
    def test_wrapped_order_value_cannot_be_mistaken_for_its_label(self):
        for marker in ("#", ":"):
            for value_first in (True, False):
                with self.subTest(marker=marker, value_first=value_first):
                    self.assertEqual(_order_value(order_words(["ORDER", "25"], marker=marker, value_first=value_first)), "25")

    def test_prefixed_numeric_orders_preserve_leading_zeroes(self):
        for lines in (["ORDER", "0025"], ["ORDER NO.", "0025"], ["ORDER NUMBER: 0025"], ["ORDER25"], ["25"]):
            with self.subTest(lines=lines):
                self.assertEqual(_order_value(order_words(lines)), "0025" if "0025" in " ".join(lines) else "25")

    def test_alphanumeric_orders_are_not_rewritten(self):
        for value in ("BATCH 4", "BATCH 3 - ZONE 1", "BATCH25", "ORDER25A", "ORDER 25A", "ORDER 25 + 26"):
            with self.subTest(value=value):
                self.assertEqual(_order_value(order_words([value])), value)

    def test_attached_order_label_punctuation_and_missing_label(self):
        for label in ("ORDER#", "ORDER:"):
            words = order_words(["ORDER", "25"])
            for item in words:
                if item["x0"] == 580 and item["text"] == "ORDER":
                    item["text"] = label
            self.assertEqual(_order_value(words), "25")
        self.assertEqual(_order_value([word("QTY:", 600, 90), word("25", 700, 150)]), "")

    def test_pdf_import_retains_full_roof_ids_and_numeric_order(self):
        expected = [["W01-02-1", "W02-03-1"], ["W03-04-1", "W01-02-2"],
                    ["W02-03-2", "W03-04-2"],
                    ["W01-02-3", "W02-03-3", "W03-04-3", "W01-02-4", "W02-03-4", "W03-04-4"]]
        pages = analyse_cnc_pdf(cnc_pdf(["ORDER", "25"], expected))["pages"]
        self.assertEqual(len(pages), len(expected))
        self.assertEqual(len({panel for page in pages for panel in page["panelIds"]}), 12)
        for page, ids in zip(pages, expected):
            self.assertEqual(page["orderNumber"], "25")
            self.assertEqual(page["panelIds"], ids)
            self.assertEqual(page["panelInstances"], [{"panelNumber": panel, "copyNumber": 1} for panel in ids])
            self.assertNotIn("Order number was not detected", page["warnings"])

    def test_pdf_import_keeps_alpha_batch_order_and_panel_suffix(self):
        page = analyse_cnc_pdf(cnc_pdf(["BATCH 4"], [["Z5W4-5a"]]))["pages"][0]
        self.assertEqual(page["orderNumber"], "BATCH 4")
        self.assertEqual(page["panelIds"], ["Z5W4-5a"])


if __name__ == "__main__":
    unittest.main()
