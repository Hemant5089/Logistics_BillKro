import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma, WeightUnit } from '@prisma/client';
import * as XLSX from 'xlsx';
import * as ExcelJS from 'exceljs';
import { PrismaService } from '../../common/prisma/prisma.service';

const REQUIRED_HEADERS = [
  'carrier name', 'awb', 'date', 'dead weight', 'volumetric weight', 'carrier updated weight',
];

type ParsedRow = {
  rowNumber: number;
  carrierName: string;
  awb: string;
  shipmentDate: Date;
  deadWeight: number;
  volumetricWeight: number;
  carrierUpdatedWeight: number;
  weightUnit: WeightUnit;
};

@Injectable()
export class WeightDisputesService {
  constructor(private readonly prisma: PrismaService) {}

  async upload(fileName: string, buffer: Buffer) {
    let rows: unknown[][];
    try {
      const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!firstSheet) throw new Error('Workbook has no sheets');
      rows = XLSX.utils.sheet_to_json(firstSheet, { header: 1, defval: '', raw: false }) as unknown[][];
    } catch {
      throw new BadRequestException('Could not read the Excel file. Please upload a valid .xlsx or .xls file.');
    }

    const headerCells = (rows[0] ?? []).map((value) => String(value).trim().toLowerCase());
    const headerIndexes = new Map(headerCells.map((header, index) => [header, index]));
    const missingHeaders = REQUIRED_HEADERS.filter((header) => !headerIndexes.has(header));
    if (missingHeaders.length) {
      throw new BadRequestException({
        message: 'The Excel file is missing required columns. Fix the header row and upload again.',
        errors: missingHeaders.map((header) => ({ row: 1, column: header, message: 'Required column is missing.' })),
      });
    }

    const validRows: ParsedRow[] = [];
    const errors: { row: number; column: string; message: string }[] = [];
    const seenAwbs = new Set<string>();
    const fileDuplicates: { row: number; awb: string; carrierName: string; reason: string }[] = [];
    const inputRows = rows.slice(1).filter((values) =>
      (values ?? []).some((value) => String(value ?? '').trim() !== ''),
    ).length;
    const cell = (values: unknown[], header: string) => String(values[headerIndexes.get(header)!] ?? '').trim();

    // Validate every row and collect every issue before creating the batch.
    for (let index = 1; index < rows.length; index++) {
      const values = rows[index] ?? [];
      if (values.every((value) => String(value ?? '').trim() === '')) continue;
      const rowNumber = index + 1;
      const carrierName = cell(values, 'carrier name');
      const awb = cell(values, 'awb');
      if (!awb) {
        errors.push({ row: rowNumber, column: 'AWB', message: 'AWB is required.' });
        continue;
      }
      const normalizedAwb = awb.trim().toLowerCase();
      if (seenAwbs.has(normalizedAwb)) {
        // Keep the first row for an AWB and report later occurrences as skipped.
        fileDuplicates.push({ row: rowNumber, awb, carrierName, reason: 'Duplicate AWB in this file; the first occurrence is kept.' });
        continue;
      }
      seenAwbs.add(normalizedAwb);
      const dateText = cell(values, 'date');
      const weightTexts = ['dead weight', 'volumetric weight', 'carrier updated weight'].map((key) => cell(values, key));
      // Delhivery and Xpressbees exports use grams; DTDC exports use kilograms.
      // Reject unrecognized carriers so unit assumptions never silently corrupt disputes.
      const weightUnit = this.getCarrierWeightUnit(carrierName);
      let rowHasError = false;
      const addError = (column: string, message: string) => {
        rowHasError = true;
        errors.push({ row: rowNumber, column, message });
      };

      if (!carrierName) addError('Carrier Name', 'Carrier name is required.');
      else if (!weightUnit) addError('Carrier Name', 'Weight unit is not configured for this carrier. Supported carriers: Delhivery (grams), XB/Xpressbees (grams), and DTDC (kilograms).');
      if (!dateText) addError('Date', 'Date is required in DD-MM-YYYY format.');
      // Parse only the exact requested date format; Date() alone accepts ambiguous formats.
      const dateMatch = /^(\d{2})-(\d{2})-(\d{4})$/.exec(dateText);
      let shipmentDate: Date | undefined;
      if (dateMatch) {
        const [, day, month, year] = dateMatch;
        const candidate = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
        if (candidate.getUTCFullYear() === Number(year) && candidate.getUTCMonth() === Number(month) - 1 && candidate.getUTCDate() === Number(day)) shipmentDate = candidate;
      }
      if (dateText && !shipmentDate) addError('Date', 'Use a real date in DD-MM-YYYY format (for example 07-03-2026).');

      const weights: number[] = [];
      ['Dead Weight', 'Volumetric Weight', 'Carrier Updated Weight'].forEach((column, weightIndex) => {
        const text = weightTexts[weightIndex];
        const value = Number(text);
        if (!text) addError(column, 'Weight is required.');
        else if (!Number.isFinite(value) || value <= 0) addError(column, 'Weight must be a positive number.');
        weights.push(value);
      });

      if (!rowHasError && shipmentDate) {
        validRows.push({ rowNumber, carrierName, awb, shipmentDate, deadWeight: weights[0], volumetricWeight: weights[1], carrierUpdatedWeight: weights[2], weightUnit: weightUnit! });
      }
    }

    if (errors.length) {
      // Throwing here guarantees no partial batch or record data is stored.
      throw new BadRequestException({ message: 'Upload stopped because the file contains invalid data. Fix the listed cells and upload again.', errors, totalErrors: errors.length });
    }
    if (!validRows.length) throw new BadRequestException('The file has no valid shipment rows to process.');

    // Existing AWBs are skipped regardless of carrier. Chunking keeps queries manageable.
    const existingAwbs = new Set<string>();
    for (let offset = 0; offset < validRows.length; offset += 250) {
      const chunk = validRows.slice(offset, offset + 250);
      const existing = await this.prisma.weightDisputeRecord.findMany({
        where: {
          OR: chunk.map((row) => ({ awb: { equals: row.awb, mode: 'insensitive' } })),
        },
        select: { awb: true },
      });
      for (const record of existing) existingAwbs.add(record.awb.trim().toLowerCase());
    }
    const databaseDuplicates = validRows
      .filter((row) => existingAwbs.has(row.awb.trim().toLowerCase()))
      .map((row) => ({
        row: row.rowNumber,
        awb: row.awb,
        carrierName: row.carrierName,
        reason: 'AWB already exists in the dispute database; this row was skipped.',
      }));
    const databaseDuplicateAwbs = new Set(databaseDuplicates.map((item) => item.awb.toLowerCase()));
    const rowsToProcess = validRows.filter((row) => !databaseDuplicateAwbs.has(row.awb.toLowerCase()));
    const duplicateEntries = [...fileDuplicates, ...databaseDuplicates];

    // A file containing only already-seen AWBs is a successful no-op, not a failed upload.
    if (!rowsToProcess.length) {
      return {
        success: true,
        batchId: null,
        fileName,
        totalRows: inputRows,
        processedRows: 0,
        eligibleRows: 0,
        ineligibleRows: 0,
        duplicateCount: duplicateEntries.length,
        duplicateEntries,
        status: 'COMPLETED',
        message: 'No new shipments were processed; all AWBs were duplicates.',
      };
    }

    // Normalize every carrier to grams: DTDC kilograms are multiplied by 1000,
    // while Delhivery/Xpressbees gram values are already in the target unit.
    const records = rowsToProcess.map((row) => {
      const { rowNumber: _rowNumber, ...sourceRow } = row;
      // Keep the source fields unchanged and store all derived weights in grams.
      const conversionFactor = row.weightUnit === WeightUnit.KILOGRAMS ? 1000 : 1;
      const deadWeightGrams = row.deadWeight * conversionFactor;
      const volumetricWeightGrams = row.volumetricWeight * conversionFactor;
      const carrierUpdatedWeightGrams = row.carrierUpdatedWeight * conversionFactor;
      const clientDeclaredWeight = Math.max(deadWeightGrams, volumetricWeightGrams);
      const maximumWeight = Math.max(deadWeightGrams, volumetricWeightGrams, carrierUpdatedWeightGrams);
      return {
        ...sourceRow,
        clientDeclaredWeight: new Prisma.Decimal(clientDeclaredWeight.toFixed(3)),
        maximumWeight: new Prisma.Decimal(maximumWeight.toFixed(3)),
        deadWeight: new Prisma.Decimal(row.deadWeight.toFixed(3)),
        volumetricWeight: new Prisma.Decimal(row.volumetricWeight.toFixed(3)),
        carrierUpdatedWeight: new Prisma.Decimal(row.carrierUpdatedWeight.toFixed(3)),
        disputeEligible: maximumWeight > clientDeclaredWeight,
      };
    });

    // Batch and all of its rows are committed together.
    const batch = await this.prisma.weightDisputeBatch.create({
      data: {
        fileName,
        totalRows: records.length,
        eligibleRows: records.filter((record) => record.disputeEligible).length,
        records: { create: records },
      },
    });
    return {
      success: true,
      batchId: batch.id,
      fileName,
      totalRows: inputRows,
      processedRows: records.length,
      eligibleRows: batch.eligibleRows,
      ineligibleRows: batch.totalRows - batch.eligibleRows,
      duplicateCount: duplicateEntries.length,
      duplicateEntries,
      status: batch.status,
    };
  }

  private getCarrierWeightUnit(carrierName: string): WeightUnit | undefined {
    const carrier = carrierName.trim().toLowerCase();
    if (carrier.includes('delhivery') || carrier === 'delivery') return WeightUnit.GRAMS;
    if (carrier === 'xb' || carrier.includes('xpressbees')) return WeightUnit.GRAMS;
    if (carrier.includes('dtdc')) return WeightUnit.KILOGRAMS;
    return undefined;
  }

  // History gives users the outcome for every successfully processed file.
  getHistory() {
    return this.prisma.weightDisputeBatch.findMany({
      orderBy: { createdAt: 'desc' },
      select: { id: true, fileName: true, totalRows: true, eligibleRows: true, status: true, createdAt: true },
    });
  }

  async createReport(startText: string, endText: string) {
    const startDate = this.parseQueryDate(startText, 'startDate');
    const endDate = this.parseQueryDate(endText, 'endDate');
    if (startDate > endDate) throw new BadRequestException('startDate must be on or before endDate.');
    const endExclusive = new Date(endDate.getTime() + 24 * 60 * 60 * 1000);
    const records = await this.prisma.weightDisputeRecord.findMany({
      where: { disputeEligible: true, shipmentDate: { gte: startDate, lt: endExclusive } },
      orderBy: [{ shipmentDate: 'asc' }, { carrierName: 'asc' }, { awb: 'asc' }],
      // Recalculate from preserved source values so reports stay correct for older
      // batches created before the canonical calculation unit changed to grams.
      select: { carrierName: true, awb: true, shipmentDate: true, deadWeight: true, volumetricWeight: true, carrierUpdatedWeight: true, weightUnit: true },
    });
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Weight Disputes');
    sheet.columns = [
      { header: 'Carrier Name', key: 'carrierName', width: 24 },
      { header: 'AWB', key: 'awb', width: 24 },
      { header: 'Date', key: 'date', width: 16 },
      { header: 'Client Declared Weight', key: 'declared', width: 25 },
      { header: 'Updated Weight', key: 'updated', width: 20 },
    ];
    for (const row of records) {
      // Date is written as DD-MM-YYYY text so Excel cannot reformat it unexpectedly.
      sheet.addRow({
        carrierName: row.carrierName,
        awb: row.awb,
        date: `${String(row.shipmentDate.getUTCDate()).padStart(2, '0')}-${String(row.shipmentDate.getUTCMonth() + 1).padStart(2, '0')}-${row.shipmentDate.getUTCFullYear()}`,
        declared: Math.max(
          row.deadWeight.toNumber(),
          row.volumetricWeight.toNumber(),
        ) * (row.weightUnit === WeightUnit.KILOGRAMS ? 1000 : 1),
        updated: Math.max(
          row.deadWeight.toNumber(),
          row.volumetricWeight.toNumber(),
          row.carrierUpdatedWeight.toNumber(),
        ) * (row.weightUnit === WeightUnit.KILOGRAMS ? 1000 : 1),
      });
    }
    return workbook;
  }

  // Query dates use the standard HTML date-input format.
  private parseQueryDate(value: string, name: string): Date {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '')) throw new BadRequestException(`${name} is required in YYYY-MM-DD format.`);
    const parsed = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw new BadRequestException(`${name} must be a real date.`);
    return parsed;
  }
}
