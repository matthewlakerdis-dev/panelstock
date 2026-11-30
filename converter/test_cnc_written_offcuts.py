"""Written offcut sizes are source facts, separate from inferred machining gaps."""
import io
import unittest

import pdfplumber
from pdfminer.fontmetrics import FONT_METRICS
from cnc_pdf import analyse_cnc_pdf, _offcuts, _written_offcuts


def drawing(length=439, wrapped=False, angle=0, note=True, source='FULL SHEET'):
    """Generate a minimal vector fixture; no customer PDF is stored in tests."""
    commands = []
    def text(x, y, value, size=10, matrix=(1, 0, 0, 1)):
        commands.append('0 0 0 rg BT /F1 %s Tf %s %s %s %s %s %s Tm (%s) Tj ET' % (size, *matrix, x, y, value))
    for x, y, value in [(60, 550, 'PROJECT:      Example'), (60, 525, 'MATERIAL:      ACM'),
                         (60, 500, 'FINISH:      Bronze'), (60, 475, 'SHEET SIZE:      4000 x 1575 ' + source),
                         (610, 550, 'SHEET # 2'), (610, 525, 'QTY: 1'), (610, 500, 'ORDER #      7'),
                         (60, 80, 'SHEET m2 6.30 PANEL m2 5.00 WASTE 20.63%')]:
        text(x, y, value)
    commands.append('0 0 0 RG 50 140 740 291.375 re S')
    used = (4000 - 439) * 740 / 4000
    commands.append(f'0 1 0 RG 50 140 {used} 291.375 re S')
    commands.append(f'1 1 0 RG {50 + used} 140 m {50 + used} 431.375 l S')
    text(100, 300, 'Z5F1-7'); text(100, 250, '439')
    if note:
        size = 6
        matrix = {0: (1, 0, 0, 1), 90: (0, 1, -1, 0), -90: (0, -1, 1, 0), 180: (-1, 0, 0, -1)}[angle]
        dx, dy = matrix[:2]
        if wrapped:
            text(740, 300, 'OFFCUT', size, matrix)
            value = f'{length} x 1575'
            advance = lambda s: sum(FONT_METRICS['Helvetica'][1][c] for c in s) * size / 1000
            offset = (advance('OFFCUT') - advance(value)) / 2
            text(740 + dx * offset + dy * 8, 300 + dy * offset - dx * 8, value, size, matrix)
        else:
            # The final word starts inside but can extend beyond the stock frame.
            text(740, 300, f'OFFCUT {length} x 1575', size, matrix)
    stream = '\n'.join(commands).encode('latin-1')
    objects = [b'<< /Type /Catalog /Pages 2 0 R >>', b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
               b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
               b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
               b'<< /Length %d >>\nstream\n' % len(stream) + stream + b'\nendstream']
    pdf, offsets = bytearray(b'%PDF-1.4\n'), [0]
    for index, obj in enumerate(objects, 1):
        offsets.append(len(pdf)); pdf.extend(b'%d 0 obj\n' % index + obj + b'\nendobj\n')
    xref = len(pdf); pdf.extend(b'xref\n0 6\n0000000000 65535 f \n')
    for offset in offsets[1:]: pdf.extend(b'%010d 00000 n \n' % offset)
    pdf.extend(b'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n' % xref)
    return bytes(pdf)


def word(text, start, end, level=100, font='Arial', colour=(0, 0, 0)):
    return {'text': text, 'upright': True, 'chars': [{'matrix': (1, 0, 0, 1, start, level),
            'x0': start, 'x1': end, 'y0': level, 'y1': level + 10,
            'fontname': font, 'non_stroking_color': colour}]}


def words(length=439, level=100):
    return [word('OFFCUT', 100, 140, level), word(str(length), 145, 165, level),
            word('x', 168, 173, level), word('1575', 176, 198, level)]


class WrittenOffcutTest(unittest.TestCase):
    def test_complete_inline_and_wrapped_notes_override_all_geometry_and_preserve_source_type(self):
        for length, wrapped in [(439, True), (626, False), (504, False), (306, True), (404, True)]:
            with self.subTest(length=length, wrapped=wrapped):
                payload = drawing(length, wrapped)
                row, = analyse_cnc_pdf(payload)['pages']
                proposal, = row['proposedOffcuts']
                self.assertEqual((proposal['length'], proposal['width']), (length, 1575))
                self.assertEqual((proposal['dimensionOrder'], proposal['cutEdgeAllowance'], proposal['confidence']), ('sheet', 0, 'written'))
                self.assertNotIn('rectangle', proposal)
                self.assertEqual(row['proposedOffcut'], proposal)
                self.assertEqual(row['stockType'], 'sheet')
                self.assertEqual(row['panelIds'], ['Z5F1-7', '439'])
                with pdfplumber.open(io.BytesIO(payload)) as document:
                    geometric = _offcuts(document.pages[0], 4000, 1575)
                self.assertEqual(proposal['layout'], geometric[0]['layout'])
                self.assertTrue(proposal['layout']['cutLines'])

    def test_rotated_complete_notes_and_unrelated_numeric_ids_remain_distinct(self):
        for angle in (0, 90, -90, 180):
            for wrapped in (False, True):
                with self.subTest(angle=angle, wrapped=wrapped):
                    row = analyse_cnc_pdf(drawing(wrapped=wrapped, angle=angle))['pages'][0]
                    self.assertEqual([(p['length'], p['width']) for p in row['proposedOffcuts']], [(439, 1575)])
                    self.assertEqual(row['panelIds'], ['Z5F1-7', '439'])

    def test_no_note_keeps_the_existing_geometry_and_real_offcut_source_title_stays_offcut(self):
        payload = drawing(note=False)
        row, = analyse_cnc_pdf(payload)['pages']
        with pdfplumber.open(io.BytesIO(payload)) as document:
            self.assertEqual(row['proposedOffcuts'], _offcuts(document.pages[0], 4000, 1575))
        self.assertEqual(row['proposedOffcuts'][0]['length'], 429)
        self.assertEqual(analyse_cnc_pdf(drawing(note=False, source='OFFCUT'))['pages'][0]['stockType'], 'offcut')

    def test_invalid_oversized_conflicting_and_excess_notes_never_produce_actionable_sizes(self):
        for length in (0, -1, 4001, '9' * 400):
            proposed, warnings = _written_offcuts(words(length), 4000, 1575, [], 1)
            self.assertEqual(proposed, []); self.assertTrue(warnings)
        conflicting = words() + [word('626', 96.5, 113.5, 88), word('x', 115.5, 120.5, 88), word('1575', 123.5, 143.5, 88)]
        self.assertEqual(_written_offcuts(conflicting, 4000, 1575, [], 1)[0], [])
        self.assertEqual(_written_offcuts(words(3000) + words(3000, 60), 4000, 1575, [], 1)[0], [])
        self.assertEqual(_written_offcuts(words(), 4000, 1575, [], 500)[0], [])
        excessive = [item for index in range(21) for item in words(1, 100 - index * 40)]
        proposed, warnings = _written_offcuts(excessive, 4000, 1575, [], 1)
        self.assertEqual(proposed, []); self.assertTrue(any('20-remnant' in value for value in warnings))

    def test_equal_sizes_at_distinct_printed_anchors_remain_separate_remnants(self):
        proposed, _ = _written_offcuts(words() + words(level=60), 4000, 1575, [], 1)
        self.assertEqual([(p['length'], p['width']) for p in proposed], [(439, 1575), (439, 1575)])
        self.assertTrue(all('rectangle' not in p and 'layout' not in p for p in proposed))

    def test_incomplete_or_interrupted_notes_require_review_without_jumping_over_foreign_style(self):
        for value in [words()[:2],
                      [word('OFFCUT', 100, 140), word('99', 142, 146, font='Other'), word('439', 148, 163), word('x', 165, 170), word('1575', 172, 192)],
                      [word('OFFCUT', 100, 140), word('439', 145, 165), word('!', 166, 167, font='Other'), word('x', 168, 173), word('1575', 176, 198)],
                      [word('OFFCUT', 100, 140), word('439', 145, 165, colour=(1, 0, 0)), word('x', 168, 173), word('1575', 176, 198)]]:
            with self.subTest(value=value):
                proposed, warnings = _written_offcuts(value, 4000, 1575, [], 1)
                self.assertIsNone(proposed); self.assertTrue(warnings)


if __name__ == '__main__':
    unittest.main()
