"""CNC scheduling must retain fabrication identifiers and CAD label orientation."""
import unittest
from pdfminer.fontmetrics import FONT_METRICS
from cnc_pdf import analyse_cnc_pdf, _panel_id


def drawing(labels=None, rotation=0):
    commands = []
    def text(x, y, angle, label, size=10):
        matrix = {0: (1, 0, 0, 1), 90: (0, 1, -1, 0), -90: (0, -1, 1, 0), 180: (-1, 0, 0, -1)}[angle]
        commands.append('BT /F1 %s Tf %s %s %s %s %s %s Tm (%s) Tj ET' % (size, *matrix, x, y, label))
    for x, y, label in [(60, 550, 'PROJECT:      Notre Dame'), (60, 525, 'MATERIAL:      Solid Aluminium 3 mm'),
                       (60, 500, 'FINISH:      Milled'), (60, 475, 'SHEET SIZE:      3000X1200'),
                       (610, 550, 'SHEET # 1'), (610, 525, 'QTY: 1'), (610, 500, 'ORDER #      21')]:
        # Header is upright.
        commands.append("BT /F1 10 Tf 1 0 0 1 %s %s Tm (%s) Tj ET" % (x, y, label))
    commands.append('50 100 740 340 re S')
    default_labels = [(100, 350, 0, 'C3F-5'), (220, 300, 0, 'C3F-49'),
                              (350, 200, 90, 'BS-2'), (450, 300, -90, 'BS-3'),
                              (100, 200, 0, 'A73-219'), (200, 150, 0, 'Z3-30a'),
                              (500, 200, 0, '1.2'), (580, 200, 0, 'B1'),
                              (100, 400, 0, 'FE'), (150, 400, 0, 'CR'),
                              (200, 400, 0, '3mm'), (250, 400, 0, 'MAX')]
    for label in default_labels if labels is None else labels:
        text(*label)
    if labels is None:
        text(20, 460, 0, 'OUTSIDE-99')
        text(600, 150, 0, 'C3F-5')  # duplicate annotation, not another scheduled identity
    stream = '\n'.join(commands).encode('latin-1')
    objects = [b'<< /Type /Catalog /Pages 2 0 R >>',
               b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
               ('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Rotate %d /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>' % rotation).encode('ascii'),
               b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
               b'<< /Length %d >>\nstream\n' % len(stream) + stream + b'\nendstream']
    pdf = bytearray(b'%PDF-1.4\n'); offsets = [0]
    for i, obj in enumerate(objects, 1):
        offsets.append(len(pdf)); pdf.extend(b'%d 0 obj\n' % i + obj + b'\nendobj\n')
    xref = len(pdf); pdf.extend(b'xref\n0 6\n0000000000 65535 f \n')
    for offset in offsets[1:]: pdf.extend(b'%010d 00000 n \n' % offset)
    pdf.extend(b'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n' % xref)
    return bytes(pdf)


class CncPanelIdTest(unittest.TestCase):
    def test_close_adjacent_caps_keep_complete_ids_in_every_text_and_page_orientation(self):
        first, second, size = 'Z5W8-12 EP-R', 'Z5W8-4 EP-R', 4.0371
        advance = sum(FONT_METRICS['Helvetica'][1][char] for char in first) * size / 1000
        for rotation in (0, 90, 180, 270):
            for angle, (dx, dy) in {0: (1, 0), 90: (0, 1), -90: (0, -1), 180: (-1, 0)}.items():
                for gap in (.4, 2.8):
                    with self.subTest(page_rotation=rotation, text_rotation=angle, gap=gap):
                        labels = [(400, 300, angle, first, size),
                                  (400 + (advance + gap) * dx, 300 + (advance + gap) * dy, angle, second, size)]
                        actual = analyse_cnc_pdf(drawing(labels, rotation))['pages'][0]['panelIds']
                        self.assertEqual(set(actual), {first, second})
                        self.assertEqual(len(actual), 2)

    def test_every_cap_side_remains_distinct_from_a_tightly_adjacent_real_main_with_letter_suffix(self):
        size, main = 4.0371, 'Z5W5-8a'
        for side in ('L', 'R', 'T', 'B'):
            first = main + ' EP-' + side
            advance = sum(FONT_METRICS['Helvetica'][1][char] for char in first) * size / 1000
            for angle, (dx, dy) in {0: (1, 0), 90: (0, 1), -90: (0, -1), 180: (-1, 0)}.items():
                with self.subTest(side=side, text_rotation=angle):
                    labels = [(400, 300, angle, first, size),
                              (400 + (advance + .4) * dx, 300 + (advance + .4) * dy, angle, main, size)]
                    actual = analyse_cnc_pdf(drawing(labels))['pages'][0]['panelIds']
                    self.assertEqual(set(actual), {first, main})
                    self.assertEqual(len(actual), 2)

    def test_real_contiguous_identifier_prefixes_and_letter_endings_are_not_lexically_stripped(self):
        for angle in (0, 90, -90, 180):
            with self.subTest(angle=angle):
                labels = [(300, 300, angle, 'EP-RZ5W8-4a EP-T', 4.0371),
                          (600, 250, angle, 'A73-219b', 4.0371)]
                actual = analyse_cnc_pdf(drawing(labels))['pages'][0]['panelIds']
                self.assertEqual(set(actual), {'EP-RZ5W8-4a EP-T', 'A73-219b'})
                self.assertEqual(len(actual), 2)

    def test_multiple_full_cap_labels_in_one_text_object_keep_their_separate_main_identity(self):
        labels = [(250, 300, 0, 'Z5W5-8a EP-T Z5W5-8a EP-B', 4.0371),
                  (600, 250, 0, 'Z5W5-8a', 4.0371)]
        for rotation in (0, 90, 180, 270):
            with self.subTest(page_rotation=rotation):
                actual = analyse_cnc_pdf(drawing(labels, rotation))['pages'][0]['panelIds']
                self.assertEqual(set(actual), {'Z5W5-8a EP-T', 'Z5W5-8a EP-B', 'Z5W5-8a'})
                self.assertEqual(len(actual), 3)

    def test_mixed_ids_and_both_rotations_survive_real_pdf_extraction(self):
        page = analyse_cnc_pdf(drawing())['pages'][0]
        self.assertEqual(set(page['panelIds']), {'C3F-5', 'C3F-49', 'BS-2', 'BS-3', 'A73-219', 'Z3-30a', '1.2', 'B1'})
        self.assertEqual(len(page['panelIds']), 8)
        self.assertNotIn('Panel IDs were not detected', page['warnings'])
        self.assertEqual(page['project'], 'Notre Dame')
        self.assertEqual(page['orderNumber'], '21')
        self.assertEqual((page['sheetWidth'], page['sheetHeight']), (3000, 1200))

    def test_plain_edge_labels_and_units_are_not_identifiers(self):
        for text in ('FE', 'CR', 'NT', 'RE', 'MAX', '3mm', '600mm', '3.12m2'):
            self.assertEqual(_panel_id({'text': text}), '')

    def test_rotation_normalization_uses_orientation_not_a_guess_from_id_format(self):
        self.assertEqual(_panel_id({'text': '3-SB', 'upright': False, 'chars': [{'matrix': (0, 1, -1, 0, 0, 0)}]}), 'BS-3')
        self.assertEqual(_panel_id({'text': 'BS-3', 'upright': False, 'chars': [{'matrix': (0, -1, 1, 0, 0, 0)}]}), 'BS-3')
        self.assertEqual(_panel_id({'text': 'ABC-1A'}), 'ABC-1A')

    def test_end_panel_suffixes_retain_all_eight_order_6_and_7_identities(self):
        labels = [(100, 340, 0, 'Z4W8-6 EP-R', 4.0371), (136, 340, 0, 'Z4W8-7 EP-R', 4.0371),
                  (100, 240, 0, 'Z4W8-7 EP-L', 4.0371), (136, 240, 0, 'Z4W8-6 EP-L', 4.0371),
                  (300, 300, 0, 'Z4W8-6', 6.72852), (600, 260, 0, 'Z4W8-7', 6.72852),
                  (300, 200, 0, 'FL-W8-6', 6.72852), (600, 400, 0, 'FL-W8-7', 6.72852)]
        expected = {label[3] for label in labels}
        for rotation in (0, 90, 180, 270):
            with self.subTest(page_rotation=rotation):
                actual = analyse_cnc_pdf(drawing(labels, rotation))['pages'][0]['panelIds']
                self.assertEqual(set(actual), expected)
                self.assertEqual(len(actual), 8)

    def test_end_panel_suffixes_follow_each_text_orientation_without_bare_duplicates(self):
        for angle in (0, 90, -90, 180):
            with self.subTest(angle=angle):
                actual = analyse_cnc_pdf(drawing([(250, 250, angle, 'Z4W8-6 EP-L'),
                                                 (500, 250, angle, 'Z4W8-7 EP-R')]))['pages'][0]['panelIds']
                self.assertEqual(set(actual), {'Z4W8-6 EP-L', 'Z4W8-7 EP-R'})
                self.assertEqual(len(actual), 2)

    def test_nearby_edge_codes_unrelated_ids_and_unattached_suffixes_do_not_merge(self):
        labels = [(100, 350, 0, 'Z4W8-1 FE EP-L'),
                  (100, 300, 0, 'Z4W8-2 Z4W8-3 EP-R'),
                  (100, 200, 0, 'Z4W8-4'), (138.34, 204, 0, 'EP-L'),
                  (300, 200, 0, 'Z4W8-5'), (350, 200, 0, 'EP-R'),
                  (500, 200, 0, 'Z4W8-6'), (539, 200, 90, 'EP-L'),
                  (600, 400, 0, 'EP-R')]
        actual = analyse_cnc_pdf(drawing(labels))['pages'][0]['panelIds']
        self.assertEqual(set(actual), {'Z4W8-1', 'Z4W8-2', 'Z4W8-3 EP-R', 'Z4W8-4', 'Z4W8-5', 'Z4W8-6'})

    def test_compound_identifier_can_arrive_as_one_word(self):
        self.assertEqual(_panel_id({'text': ' Z4W8-6   EP-L '}), 'Z4W8-6 EP-L')
        self.assertEqual(_panel_id({'text': 'R-PE 7-8W4Z', 'upright': False,
                                   'chars': [{'matrix': (0, 1, -1, 0, 0, 0)}]}), 'Z4W8-7 EP-R')

    def test_top_and_bottom_caps_survive_split_words_and_page_and_text_rotations(self):
        for page_rotation in (0, 90, 180, 270):
            for angle in (0, 90, -90, 180):
                with self.subTest(page_rotation=page_rotation, angle=angle):
                    labels = [(250, 250, angle, 'P7-8b EP-B'),
                              (500, 250, angle, 'P7-9 EP-T')]
                    actual = analyse_cnc_pdf(drawing(labels, page_rotation))['pages'][0]['panelIds']
                    self.assertEqual(set(actual), {'P7-8b EP-B', 'P7-9 EP-T'})
                    self.assertEqual(len(actual), 2)

    def test_top_and_bottom_suffixes_do_not_join_unrelated_or_unattached_labels(self):
        labels = [(100, 350, 0, 'P7-1 FE EP-B'),
                  (100, 300, 0, 'P7-2 P7-3 EP-T'),
                  (100, 200, 0, 'P7-4'), (138.34, 204, 0, 'EP-B'),
                  (300, 200, 0, 'P7-5'), (350, 200, 0, 'EP-T'),
                  (500, 200, 0, 'P7-6'), (539, 200, 90, 'EP-B'),
                  (600, 400, 0, 'EP-T')]
        actual = analyse_cnc_pdf(drawing(labels))['pages'][0]['panelIds']
        self.assertEqual(set(actual), {'P7-1', 'P7-2', 'P7-3 EP-T', 'P7-4', 'P7-5', 'P7-6'})

    def test_top_and_bottom_compound_identifiers_can_arrive_as_one_word(self):
        self.assertEqual(_panel_id({'text': ' P7-8b   EP-B '}), 'P7-8b EP-B')
        self.assertEqual(_panel_id({'text': 'P7-9 EP-T'}), 'P7-9 EP-T')
        self.assertEqual(_panel_id({'text': 'T-PE 9-7P', 'upright': False,
                                   'chars': [{'matrix': (0, 1, -1, 0, 0, 0)}]}), 'P7-9 EP-T')

    def test_offcut_dimensions_are_not_ids_but_the_same_real_numeric_id_survives(self):
        labels = [(150, 350, 0, 'OFFCUT 714 x 2694'),
                  (150, 250, 0, '714'), (350, 250, 0, 'P8-1')]
        actual = analyse_cnc_pdf(drawing(labels))['pages'][0]['panelIds']
        self.assertEqual(set(actual), {'714', 'P8-1'})
        self.assertEqual(len(actual), 2)

    def test_offcut_notes_follow_each_text_and_page_rotation(self):
        for rotation in (0, 90, 180, 270):
            for angle in (0, 90, -90, 180):
                with self.subTest(page_rotation=rotation, angle=angle):
                    labels = [(250, 250, angle, 'OFFCUT 1234 x 789'),
                              (500, 350, 0, 'P8-2 EP-B')]
                    actual = analyse_cnc_pdf(drawing(labels, rotation))['pages'][0]['panelIds']
                    self.assertEqual(set(actual), {'P8-2 EP-B'})

    def test_multiple_offcut_notes_accept_spacing_and_multiplication_signs(self):
        for note in ('OFFCUT   1234   x   789', 'OFFCUT 1234 \u00d7 789',
                     'OFFCUT 1234x789', 'offcut: 1234 x789'):
            with self.subTest(note=note):
                labels = [(150, 350, 0, note), (150, 250, 0, 'OFFCUT 450 x 600'),
                          (500, 200, 0, '1.2'), (600, 300, 90, 'P8-3 EP-T')]
                actual = analyse_cnc_pdf(drawing(labels))['pages'][0]['panelIds']
                self.assertEqual(set(actual), {'1.2', 'P8-3 EP-T'})

    def test_offcut_words_without_a_complete_aligned_size_do_not_hide_numeric_ids(self):
        labels = [(100, 350, 0, 'OFFCUT'), (150, 350, 0, '1234'),
                  (200, 300, 0, 'x'), (250, 350, 0, '789'),
                  (100, 200, 0, 'OFFCUT'), (500, 200, 0, '42 x 99'),
                  (650, 300, 0, 'OFFCUT-7')]
        actual = analyse_cnc_pdf(drawing(labels))['pages'][0]['panelIds']
        self.assertEqual(set(actual), {'1234', '789', '42', '99', 'OFFCUT-7'})

    def test_wrapped_offcut_sizes_require_matching_font_line_spacing_and_centre(self):
        for angle in (0, 90, -90, 180):
            with self.subTest(angle=angle):
                dx, dy = {0: (1, 0), 90: (0, 1), -90: (0, -1), 180: (-1, 0)}[angle]
                x, y = 400 - 1.68 * dx + 12 * dy, 300 - 1.68 * dy - 12 * dx
                labels = [(400, 300, angle, 'OFFCUT'), (x, y, angle, '450 x 600'),
                          (100, 200, 0, '450'), (600, 200, 0, 'P8-4'),
                          (100, 350, 0, 'OFFCUT'), (500, 338, 0, '77 x 88')]
                actual = analyse_cnc_pdf(drawing(labels))['pages'][0]['panelIds']
                self.assertEqual(set(actual), {'450', 'P8-4', '77', '88'})


if __name__ == '__main__':
    unittest.main()

class PhysicalPanelCopiesTest(unittest.TestCase):
    def test_rotated_separate_labels_become_physical_copies_without_renaming_ids(self):
        for angle in (0, 90, -90, 180):
            for rotation in (0, 90, 180, 270):
                labels = [(130, 200, angle, 'BS-6'), (300, 200, angle, 'BS-6'),
                          (470, 200, angle, 'BS-6'), (650, 300, angle, 'C3F-1')]
                page = analyse_cnc_pdf(drawing(labels, rotation))['pages'][0]
                copies = [row for row in page['panelInstances'] if row['panelNumber'] == 'BS-6']
                self.assertEqual(copies, [{'panelNumber': 'BS-6', 'copyNumber': n} for n in (1, 2, 3)])
                self.assertEqual(len(page['panelInstances']), 4)
                self.assertEqual(page['panelIds'].count('BS-6'), 1)  # legacy clients remain compatible
                self.assertEqual(page['quantity'], 1)

    def test_overlaid_pdf_text_and_external_purchase_summary_do_not_add_pieces(self):
        labels = [(130, 200, 0, 'BS-6'), (130, 200, 0, 'BS-6'),
                  (300, 200, 0, 'BS-6'), (100, 50, 0, 'BS-6 x 2')]
        page = analyse_cnc_pdf(drawing(labels))['pages'][0]
        self.assertEqual(page['panelInstances'], [{'panelNumber': 'BS-6', 'copyNumber': 1}, {'panelNumber': 'BS-6', 'copyNumber': 2}])

    def test_superscript_area_labels_keep_cnc_area_separate_from_copy_areas(self):
        page = analyse_cnc_pdf(drawing([(100, 300, 0, 'BS-6'), (200, 300, 0, 'BS-6'),
                                        (300, 300, 0, 'BS-6'),
                                        (50, 460, 0, 'Sheet m² 3.60 Panel m² 1.92 Waste % 46.7')]))['pages'][0]
        self.assertEqual(page['printedSheetArea'], 3.6)
        self.assertEqual(page['panelArea'], 1.92)
        self.assertEqual(len(page['panelInstances']), 3)
