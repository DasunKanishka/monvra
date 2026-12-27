// ExcelJS's optional unzipper S3 integration is not used by Monvra.
function unavailable(): never {
  throw new Error('S3 spreadsheet streams are unavailable');
}

export { unavailable as GetObjectCommand, unavailable as HeadObjectCommand };
