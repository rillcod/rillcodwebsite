import { describe, expect, it } from 'vitest';
import { parsePaymentUploadText } from './parse-payment-upload';

const WOF_2ND_TERM_OCR = `
WORD OF FAITH GROUP OF SCHOOLS
Master Student Payment & Receipt Register
Organization: Sorted by Class Level Session / Terms: 2025/2026 (2nd & 3rd Term)
Currency / Reference: Naira (₦) / Teller & Receipt Log Total Unique Records: 49 Entries
SECOND TERM REGISTER (JANUARY – MARCH 2026) 37 ENTRIES
S/N DATE NAME OF STUDENT CLASS
AMOUNT (₦) /
TELLER NO.
VERIFI
ED
RECEIPT
NO.
1 16/02/26 Odiahi Jason BASIC 1 0029930
2 13/02/26 Ahonsi Testimony Geela BASIC 2P 20,000 0029925
3 16/02/26 Ekhator Osarumwense BASIC 2P 0029929
4 09/01/26
Omondeagbon Bezaleel
Inegbenose
BASIC 2R 20,000 0028853
5 13/03/26 Osato-Emokpae Oghosa BASIC 2P 20,000 0029934
6 29/06/26 Pewo Paul A. BASIC 2 20,000 2511
7 09/07/26 Piwo Paul A. BASIC 2 20,000 2512
8 15/01/26 Ameh Damian BASIC 3E 81667 0029916
9 20/01/26 Edet Precious BASIC 3 20,000 0028857
10 06/02/26 Imarenezor Bobby BASIC 3P 20,000 0029927
11 12/01/26 Kingsley Nathaniel BASIC 3D 20,000 0029915
12 16/03/26 Okeke Chiamanda BASIC 3P 20,000 0028861
13 14/01/26 Uwuoruya Aisosa Fortune BASIC 3R 20,000 0028854
14 21/01/26 Bazuaye Florence BASIC 4E 7206 28235
15 28/01/26 Eromosele George BASIC 4E 20,000 0029922
16 08/01/26 Osasu-Oviaesu Efeomo BASIC 4E 20,000 0028852
17 13/03/26 Osato-Emokpae Itohosa BASIC 4P 20,000 0029933
18 Awesome A. BASIC 5P
19 28/01/26 Obomwense Odion Joshua BASIC 5P 20,000 0029924
20 22/01/26 Osahon Osemota Ekpenede BASIC 5P POS 0028859
21 12/01/26 Kingsley Akhon Bryan BASIC 6D 20,000 0029914
22 28/01/26 Obomwense Odion Preston BASIC 6D 29923 0029923
23 16/03/26 Okeke Chikamso BASIC 6D 20,000 0028860
24 26/01/26 Panama Princess BASIC 6D 20,000 0029918
25 26/01/26 Ugbo Princess BASIC 6D 20,000 0029918
26 21/01/26 Adigwe Sharon Chidera JSS 1 0029917
27 07/01/26 George Praise JSS 1 20,000 0028851
Word of Faith Group of Schools — Master Student Payment & Receipt Register Page 1 of 2
S/N DATE NAME OF STUDENT CLASS
28 16/02/26 Odiahi Jordan JSS 1 0029931
29 29/01/26 Eromosele Benedict JSS 2 0029921
30 28/01/26 Oshotse Frances JSS 2 ✓ 0029920
31 28/01/26 Oshotse Frank O. JSS 2B 0029919
32 16/02/26 Odiahi Jasmine JSS 3 ✓ 0029932
33 06/02/26 Binitie Michael Boluwatiwi SSS 1B 0029926
34 20/01/26 Edet Favour SSS 1 20,000 0028858
35 10/02/26 Ekhator Erhun SSS 1B 0029928
36 15/01/26 Eze Ezichi Justin SSS 1C 20,000 0028855
37 16/01/26 Okojie Jeffrey SSS 1B 20,000 0028856
`;

const WOF_3RD_TERM_OCR = `
THIRD TERM REGISTER (APRIL – JULY 2026) 12 ENTRIES
S/N DATE NAME OF STUDENT CLASS
1 29/06/26 Ekhator Osarumwense BASIC 2 20,000 ✓ 2509
2 06/05/26 Mabiayaku Jason Efetobore BASIC 2E 20,000 2504
3 24/06/26 Omondeagbon Bezaleel BASIC 2B 20,000 2508
4 29/06/26 Pewo Paul A. BASIC 2 20,000 2511
5 09/07/26 Piwo Paul A. BASIC 2 20,000 2512
6 07/05/26 Bazuaye Aisosa Florence BASIC 4E 20,000 2505
7 27/04/26 Ikharo Eromosele Jotham BASIC 4R 20,000 2502
8 28/04/26 Adigwe Sharon Chidera JSS 1 20,000 2503
9 12/05/26 Oshotse Francis Oshotahinite JSS 2A 20,000 2506
10 09/04/26 Binitie Michael Boluwatiwi SSS 1B 20,000 2501
11 29/06/26 Ekhator Erhun SSS 1 20,000 2510
12 12/05/26 Oshotse Frank O. SSS 2B 20,000 2507
Register Notes: Primary classes are standardized to BASIC.
`;

const WOF_1ST_TERM_2026_OCR = `
RILLCOD TECHNOLOGIES
FEE COLLECTION SCHEDULE
School: WORD OF FAITH GROUP OF SCHOOL Term: 2026/2027 · First Term Sorted: Class → Name
# STUDENT FULL NAME CLASS AMOUNT (₦) RECEIPT NO. DATE OF PAYMENT
BASIC 1 2 STUDENTS · ₦40,000
1 Omondeagbon Adiella Ofure Basic 1 ₦20,000 6653 23 Sept 2026
2 Uwuoruya Osasere Zion Basic 1 ₦20,000 6666 27 Nov 2026
BASIC 3 3 STUDENTS · ₦60,000
1 Bezaleel Inegbenose Omodeagbon Basic 3 ₦20,000 6654 23 Sept 2026
2 Jason Efetobore Mabiuyaku Basic 3E ₦20,000 6655 28 Sept 2026
3 Osarumwese Ekhator Basic 3 ₦20,000 6660 09 Nov 2026
BASIC 4 1 STUDENT · ₦20,000
1 Aisosa Fortune Uwuoruya Basic 4 ₦20,000 6665 27 Nov 2026
BASIC 5 2 STUDENTS · ₦40,000
1 Ikhuru Jotham Basic 5 ₦20,000 6656 30 Sept 2026
2 Ken-Legemah Izoduwa Goodluck Basic 5 ₦20,000 6664 26 Nov 2026
JSS 1 3 STUDENTS · ₦60,000
1 Eboh-Onokwe Jeremy JSS 1E ₦20,000 6657 30 Sept 2026
2 Imonah Aimalohi Joanna JSS 1B ₦20,000 6658 06 Oct 2026
3 Olubakin David JSS 1C ₦20,000 6659 09 Oct 2026
JSS 2 1 STUDENT · ₦20,000
1 Ken-Legemah Osasuyi Derrick JSS 2 ₦20,000 6663 26 Nov 2026
SS 2 3 STUDENTS · ₦60,000
1 Binite Michael Boluwatiwi SS 2 ₦20,000 6651 20 Aug 2026
2 Ekhator Erhun SS 2 ₦20,000 6661 09 Nov 2026
3 Ken-Legemah Osasogie Wendy SS 2 ₦20,000 6662 26 Nov 2026
UNASSIGNED 1 STUDENT · ₦20,000
1 Omondeagbon Emmanuel — ₦20,000 81871 23 Sept 2026
CLASS-BY-CLASS SUMMARY BREAKDOWN (8 CLASSES)
Basic 1 2 2 ₦40,000 ₦34,000 ₦6,000
TOTAL (8 Classes) 16 16 ₦320,000 ₦272,000 ₦48,000
`;

describe('parsePaymentUploadText (real PDF OCR registers)', () => {
  it('extracts all 37 Second Term rows including wrapped names, blank amounts, POS, and Teller numbers', () => {
    const rows = parsePaymentUploadText(WOF_2ND_TERM_OCR);
    expect(rows).toHaveLength(37);
    // Row 4 wrapped name
    expect(rows[3]).toMatchObject({
      student_name: 'Omondeagbon Bezaleel Inegbenose',
      class_name: 'BASIC 2R',
      amount: 20000,
      receipt_no: '0028853',
      payment_date: '2026-01-09',
    });
    // Row 8 Teller no 81667 is NOT treated as ₦81,667
    expect(rows[7]).toMatchObject({
      student_name: 'Ameh Damian',
      class_name: 'BASIC 3E',
      amount: 0,
      receipt_no: '0029916',
    });
    // Row 18 Awesome A. with no date/receipt still preserved
    expect(rows[17]).toMatchObject({
      student_name: 'Awesome A.',
      class_name: 'BASIC 5P',
    });
    // Row 20 POS
    expect(rows[19]).toMatchObject({
      student_name: 'Osahon Osemota Ekpenede',
      class_name: 'BASIC 5P',
      amount: 0,
      receipt_no: '0028859',
    });
  });

  it('extracts all 12 Third Term rows cleanly and stops at Register Notes', () => {
    const rows = parsePaymentUploadText(WOF_3RD_TERM_OCR);
    expect(rows).toHaveLength(12);
    expect(rows[0]).toMatchObject({
      student_name: 'Ekhator Osarumwense',
      class_name: 'BASIC 2',
      amount: 20000,
      receipt_no: '2509',
      payment_date: '2026-06-29',
    });
    expect(rows[11]).toMatchObject({
      student_name: 'Oshotse Frank O.',
      class_name: 'SSS 2B',
      amount: 20000,
      receipt_no: '2507',
      payment_date: '2026-05-12',
    });
  });

  it('extracts all 16 First Term schedule rows, handles Sept dates and Unassigned, and stops before summary table', () => {
    const rows = parsePaymentUploadText(WOF_1ST_TERM_2026_OCR);
    expect(rows).toHaveLength(16);
    expect(rows[0]).toMatchObject({
      student_name: 'Omondeagbon Adiella Ofure',
      class_name: 'Basic 1',
      amount: 20000,
      receipt_no: '6653',
      payment_date: '2026-09-23',
    });
    expect(rows[15]).toMatchObject({
      student_name: 'Omondeagbon Emmanuel',
      class_name: '',
      amount: 20000,
      receipt_no: '81871',
      payment_date: '2026-09-23',
    });
  });

  it('never lets a lone round receipt number (e.g. 2500 or 0029930) jump into Amount', () => {
    const sample = `
1 16/02/26 Odiahi Jason BASIC 1 0029930
2 14/05/26 Jane Doe BASIC 2 2500
3 14/05/26 John Doe BASIC 3 20,000 2500
`;
    const rows = parsePaymentUploadText(sample);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ student_name: 'Odiahi Jason', amount: 0, receipt_no: '0029930' });
    expect(rows[1]).toMatchObject({ student_name: 'Jane Doe', amount: 0, receipt_no: '2500' });
    expect(rows[2]).toMatchObject({ student_name: 'John Doe', amount: 20000, receipt_no: '2500' });
  });

  it('recovers broken-glyph PDF dates ("23 Sept 202"), orphan date lines above rows, and wrapped names above serial rows', () => {
    const brokenGlyphPdf = `
FEE COLLECTION SCHEDULE
School: WORD OF FAITH GROUP OF SCHOOL Term: 202   /2027 · First Term Sorted: Class → Name
# STUDENT FULL NAME CLASS AMOUNT ( ₦ ) RECEIPT NO. DATE OF PAYMENT
BASIC 1 2 STUDENTS · ₦ 40,000
23 Sept 202  
1 Omondeagbon Adiella Ofure Basic 1 ₦ 20,000 6653
2 Uwuoruya Osasere Zion Basic 1 ₦ 20,000 6666 27 Nov 202  
BASIC 3 3 STUDENTS · ₦   0,000
1 Bezaleel Inegbenose Omodeagbon Basic 3 ₦ 20,000 6654 23 Sept 202  
2 Jason Efetobore Mabiuyaku Basic 3E ₦ 20,000 6655 2   Sept 202  
09 Nov 202  
3 Osarumwese Ekhator Basic 3 ₦ 20,000 6660
Omondeagbon Bezaleel
4 09/01/26 BASIC 2R 20,000 0028853
Inegbenose
`;
    const rows = parsePaymentUploadText(brokenGlyphPdf);
    expect(rows).toHaveLength(6);
    expect(rows[0]).toMatchObject({
      student_name: 'Omondeagbon Adiella Ofure',
      class_name: 'Basic 1',
      amount: 20000,
      receipt_no: '6653',
      payment_date: '2026-09-23',
    });
    expect(rows[1]).toMatchObject({
      student_name: 'Uwuoruya Osasere Zion',
      receipt_no: '6666',
      payment_date: '2026-11-27',
    });
    expect(rows[3]).toMatchObject({
      student_name: 'Jason Efetobore Mabiuyaku',
      receipt_no: '6655',
      payment_date: '2026-09-02',
    });
    expect(rows[4]).toMatchObject({
      student_name: 'Osarumwese Ekhator',
      receipt_no: '6660',
      payment_date: '2026-11-09',
    });
    expect(rows[5]).toMatchObject({
      student_name: 'Omondeagbon Bezaleel Inegbenose',
      class_name: 'BASIC 2R',
      amount: 20000,
      receipt_no: '0028853',
      payment_date: '2026-01-09',
    });
  });

  it('strips HTML/CSS blocks completely so CSS rules never leak into student names', () => {
    const htmlDoc = `<!DOCTYPE html><html><head><style>
      body { font-family: Arial, sans-serif; padding: 12px; color: #0f172a; }
      .header { border-top: 3px solid #0f172a; display: flex; }
      tbody td { border: 1px solid #cbd5e1; padding: 6px 8px; }
    </style></head><body>
      <table>
        <thead><tr><th>#</th><th>Student Name</th><th>Class</th><th>Amount</th><th>Receipt No.</th><th>Date Paid</th></tr></thead>
        <tbody>
          <tr><td>1</td><td>Adaeze Okafor</td><td>Basic 4</td><td>₦20,000</td><td>WOF-101</td><td>08/12/2025</td></tr>
          <tr><td>2</td><td>David Olubakin</td><td>JSS 1C</td><td>₦20,000</td><td>WOF-102</td><td>12/01/2026</td></tr>
        </tbody>
      </table>
    </body></html>`;
    const rows = parsePaymentUploadText(htmlDoc);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      student_name: 'Adaeze Okafor',
      class_name: 'Basic 4',
      amount: 20000,
      receipt_no: 'WOF-101',
      payment_date: '2025-12-08',
    });
    expect(rows[1]).toMatchObject({
      student_name: 'David Olubakin',
      class_name: 'JSS 1C',
      amount: 20000,
      receipt_no: 'WOF-102',
      payment_date: '2026-01-12',
    });
  });
});
