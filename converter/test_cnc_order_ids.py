"""Numeric order prefixes and full multi-segment panel IDs in CNC imports."""
import io
import unittest

from reportlab.pdfgen import canvas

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
    """Draw a small title block and stock outlines; no uploaded file fixture."""
    output = io.BytesIO()
    pdf = canvas.Canvas(output, pagesize=(840, 600))
    for number, ids in enumerate(sheet_ids, 1):
        pdf.setFont("Helvetica", 12)
        for label, value, y in (("PROJECT:", "SAMPLE PROJECT", 555),
                                ("MATERIAL:", "ALPOLIC 4mm NC", 525),
                                ("FINISH:", "CHAMPAGNE MET", 475),
                                ("SIZE:", "4000 x 1270 FULL SHEET", 435)):
            pdf.drawString(20, y, label)
            pdf.drawString(150, y, value)
        pdf.drawString(580, 555, "SHEET #")
        pdf.drawString(730, 555, str(number))
        pdf.drawString(610, 525, "QTY:")
        pdf.drawString(730, 525, "1")
        pdf.drawString(580, 475, "ORDER")
        pdf.drawString(632, 475, "#")
        pdf.drawString(580, 435, "SYSTEM:")
        pdf.drawString(700, 435, "Z TAGS")
        # Larger wrapped value starts above the label, reproducing reading
        # order where its ORDER token is returned before the label's token.
        pdf.setFont("Helvetica", 24)
        for index, text in enumerate(order_lines):
            pdf.drawString(680, 495 - index * 30, text)
        pdf.setStrokeColorRGB(0, 0, 0)
        pdf.rect(100, 200, 400, 127)
        pdf.setFont("Helvetica", 8 if len(ids) > 3 else 10)
        cell_width = min(110, 380 / len(ids))
        for index, panel in enumerate(ids):
            x = 110 + index * cell_width
            pdf.setStrokeColorRGB(1, 0, 0)
            pdf.rect(x, 210, cell_width - 15, 75)
            pdf.setFillColorRGB(0, 0, 0)
            pdf.drawString(x + 6, 245, panel)
        pdf.drawString(20, 100, "SHEET m2 5.08 PANEL m2 2.28 WASTE 55.12%")
        pdf.showPage()
    pdf.save()
    return output.getvalue()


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
