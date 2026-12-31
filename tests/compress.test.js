const fs = require('fs');
const path = require('path');
const vm = require('vm');

// Load the browser script without submitting a form or starting a PHP server.
const context = { document: { addEventListener() {} } };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/js/compress.js'), 'utf8'), context);

test.each([
    ['attachment; filename="file_compressed.pdf"', 'file_compressed.pdf'],
    ['attachment; filename=file_compressed.pdf', 'file_compressed.pdf'],
    ['attachment; filename="C%2B%2B+%26+100%25_compressed.pdf"', 'C++ & 100%_compressed.pdf'],
    ['attachment; filename="r%C3%A9sum%C3%A9+%231_ocr.pdf"', 'résumé #1_ocr.pdf'],
    ['attachment; filename="literal%2520_compressed.pdf"', 'literal%20_compressed.pdf'],
    ['attachment; filename="A%3B+%22B%22.pdf"', 'A; "B".pdf'],
    ['attachment; filename="A; \\"B\\".pdf"; size=20', 'A; "B".pdf'],
    ['attachment; filename="100%.pdf"', '100%.pdf'],
    ['attachment; filename=""', 'document.pdf'],
    ['attachment; filename="   "', 'document.pdf'],
    ['attachment; filename="%20+"', 'document.pdf'],
    ['attachment; filename="unterminated.pdf', 'document.pdf'],
    ['attachment', 'document.pdf'],
    ['', 'document.pdf'],
    [null, 'document.pdf'],
])('Nom du fichier après compression ou OCR : %s', (header, expected) => {
    expect(context.getProcessedPdfFilename(header)).toBe(expected);
});
