import { setBundledReportFonts } from '../src/report-pdf.js';
import { bundledFont } from './fonts.js';
import worker from '../src/worker.js';

setBundledReportFonts(bundledFont);

export default worker;
