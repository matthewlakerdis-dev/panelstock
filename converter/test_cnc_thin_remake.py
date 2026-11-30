"""Synthetic regressions for thin offcut sheets with complete cap/remake labels.

The fixture is generated in memory; no customer drawing is embedded here.
"""
import unittest
from types import SimpleNamespace

from pdfminer.fontmetrics import FONT_METRICS
from cnc_pdf import analyse_cnc_pdf, _sheet_rects


CAPS = {'Z1W7-2 EP-R', 'Z1W7-3 EP-R', 'Z1W7-4 EP-R',
        'Z1W7-5 EP-R', 'Z1W7-6 EP-R', 'Z1W8-3 EP-L'}
ALIASES = {'17-2', '17-3', '17-4', '17-5', '17-6', '18-3'}


def drawing(angle=0, header='REMAKE 27-11-2026', first_row=None, extra_labels=()):
    """Small vector PDF: black stock outline, cyan full IDs, black remake note."""
    commands = []
    def text(x, y, value, size=10, font='Helvetica', colour='0 0 0'):
        face = 'F1' if font == 'Helvetica' else 'F2'
        commands.append(f'{colour} rg BT /{face} {size} Tf 1 0 0 1 {x} {y} Tm ({value}) Tj ET')
    for x, y, value in [(50, 565, 'PROJECT:      141 QUEEN ST'),
                         (50, 545, 'MATERIAL:      PROCLAD'), (50, 525, 'FINISH:      BRONZE MET'),
                         (50, 495, 'SHEET SIZE:      2700 x 389 OFFCUT'),
                         (650, 565, 'SHEET #      14'), (650, 545, 'QTY:      1'),
                         (650, 525, 'ORDER #'), (710, 525, 'BATCH 3 -'),
                         (710, 513, 'ZONE 1'), (650, 495, 'SYSTEM:      -'),
                         (100, 130, 'SHEET m2 1.05 PANEL m2 0.32 WASTE 69.73%')]:
        text(x, y, value)
    matrix = {0: '1 0 0 1 200 200', 90: '0 1 -1 0 400 100',
              180: '-1 0 0 -1 632 262.24', 270: '0 -1 1 0 300 532'}[angle]
    commands.append('q ' + matrix + ' cm 0 0 0 RG 0 0 432 62.24 re S')
    positions = [(20, 50), (110, 45), (200, 50), (50, 20), (110, 25), (200, 20)]
    for (x, y), label in zip(positions, sorted(CAPS)):
        text(x, y, label, 4.0371, colour='0 1 1')
    for x, y, label in extra_labels:
        text(x, y, label, 4.0371, colour='0 1 1')
    size = 6.7
    width = lambda value, font='Helvetica': sum(FONT_METRICS[font][1][char] for char in value) * size / 1000
    text(320, 43, header, size)
    rows = [first_row or [('17-2 R, 17-3 R, 17-4 R', 'Helvetica', '0 0 0')],
            [('17-5 R, 17-6 R, 18-3 L', 'Helvetica', '0 0 0')]]
    for index, segments in enumerate(rows):
        x = 320 + (width(header) - sum(width(value, font) for value, font, _ in segments)) / 2
        for value, font, colour in segments:
            text(x, 35 - index * 8, value, size, font, colour)
            x += width(value, font)
    commands.append('Q')
    stream = '\n'.join(commands).encode('latin-1')
    objects = [b'<< /Type /Catalog /Pages 2 0 R >>', b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
               b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 4 0 R /F2 6 0 R >> >> /Contents 5 0 R >>',
               b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
               b'<< /Length %d >>\nstream\n' % len(stream) + stream + b'\nendstream',
               b'<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding >>']
    pdf, offsets = bytearray(b'%PDF-1.4\n'), [0]
    for index, obj in enumerate(objects, 1):
        offsets.append(len(pdf)); pdf.extend(b'%d 0 obj\n' % index + obj + b'\nendobj\n')
    xref = len(pdf); pdf.extend(b'xref\n0 7\n0000000000 65535 f \n')
    for offset in offsets[1:]: pdf.extend(b'%010d 00000 n \n' % offset)
    pdf.extend(b'trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n' % xref)
    return bytes(pdf)


class ThinRemakeTest(unittest.TestCase):
    def test_thin_sheet_preserves_six_complete_caps_and_shared_metadata(self):
        row, = analyse_cnc_pdf(drawing())['pages']
        self.assertEqual(set(row['panelIds']), CAPS)
        self.assertEqual(len(row['panelIds']), 6)
        self.assertEqual(row['orderNumber'], 'BATCH 3 -ZONE 1')
        self.assertEqual((row['sheetNumber'], row['quantity'], row['stockType']), ('14', 1, 'offcut'))
        self.assertEqual((row['sheetWidth'], row['sheetHeight'], row['panelArea']), (2700, 389, .32))

    def test_drawn_axes_and_note_text_can_rotate_independently_of_the_title_block(self):
        for angle in (0, 90, 180, 270):
            with self.subTest(angle=angle):
                self.assertEqual(set(analyse_cnc_pdf(drawing(angle))['pages'][0]['panelIds']), CAPS)

    def test_numeric_ids_and_numeric_caps_elsewhere_are_not_annotation_aliases(self):
        ids = set(analyse_cnc_pdf(drawing(extra_labels=[(15, 35, '17-2'), (15, 10, '17-2 EP-R')]))['pages'][0]['panelIds'])
        self.assertEqual(ids, CAPS | {'17-2', '17-2 EP-R'})

    def test_remake_without_a_complete_date_never_hides_numeric_ids(self):
        for header in ('REMAKE', 'REMAKE not-a-date', 'REMAKE 99-99-9999'):
            with self.subTest(header=header):
                ids = set(analyse_cnc_pdf(drawing(header=header))['pages'][0]['panelIds'])
                self.assertTrue(CAPS | ALIASES <= ids)

    def test_malformed_or_mixed_style_rows_stop_annotation_exclusion(self):
        for row in [[('17-2 R, CHECK', 'Helvetica', '0 0 0')],
                    [('17-2 R, ', 'Helvetica', '0 0 0'), ('CHECK ', 'Times-Roman', '0 0 0'), ('17-3 R', 'Helvetica', '0 0 0')],
                    [('17-2 R, ', 'Helvetica', '0 0 0'), ('CHECK ', 'Helvetica', '1 0 0'), ('17-3 R', 'Helvetica', '0 0 0')]]:
            with self.subTest(row=row):
                ids = set(analyse_cnc_pdf(drawing(first_row=row))['pages'][0]['panelIds'])
                self.assertTrue(CAPS | {'17-2', '17-5', '17-6', '18-3'} <= ids)

    def test_thin_admission_requires_printed_aspect_and_one_substantial_positive_axis(self):
        rectangle = {'stroke': True, 'width': 432, 'height': 62.24}
        page = SimpleNamespace(width=842, height=595, rects=[rectangle])
        self.assertEqual(_sheet_rects(page), [])
        self.assertEqual(_sheet_rects(page, 2700, 1200), [])
        self.assertEqual(_sheet_rects(page, 2700, 389), [rectangle])
        for width, height in [(100, 100 * 389 / 2700), (0, 62.24), (-432, 62.24), (float('nan'), 62.24), (float('inf'), 62.24)]:
            with self.subTest(width=width, height=height):
                page.rects = [{**rectangle, 'width': width, 'height': height}]
                self.assertEqual(_sheet_rects(page, 2700, 389), [])
        page.rects = [{**rectangle, 'stroke': False}]
        self.assertEqual(_sheet_rects(page, 2700, 389), [])

    def test_legacy_normal_rectangles_keep_their_existing_mismatch_guard_path(self):
        normal = {'stroke': True, 'width': 400, 'height': 200}
        thin = {'stroke': True, 'width': 432, 'height': 62.24}
        self.assertEqual(_sheet_rects(SimpleNamespace(width=842, height=595, rects=[normal, thin]), 2700, 389), [normal])


if __name__ == '__main__':
    unittest.main()
