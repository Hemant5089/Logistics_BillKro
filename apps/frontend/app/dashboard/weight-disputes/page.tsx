"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  Download,
  FileSpreadsheet,
  RefreshCw,
  Scale,
  UploadCloud,
} from "lucide-react";
import {
  WeightDisputeBatch,
  WeightDisputeDuplicate,
  WeightDisputeService,
  WeightDisputeValidationError,
} from "@/services/weight-dispute.service";

type UploadError = { message: string; errors?: WeightDisputeValidationError[] };

const cardClass = "rounded-2xl border border-slate-200 bg-white shadow-sm";
const inputClass = "h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-4 focus:ring-blue-100";

export default function WeightDisputesPage() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [history, setHistory] = useState<WeightDisputeBatch[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const [uploadError, setUploadError] = useState<UploadError | null>(null);
  const [skippedDuplicates, setSkippedDuplicates] = useState<WeightDisputeDuplicate[]>([]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      setHistory(await WeightDisputeService.history());
    } catch (error) {
      console.error(error);
      setNotice("Could not load upload history. Use Refresh to try again.");
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  function selectFile(nextFile?: File) {
    setFile(nextFile ?? null);
    setNotice("");
    setUploadError(null);
    setSkippedDuplicates([]);
  }

  async function uploadFile() {
    if (!file) {
      setNotice("Choose an Excel file before uploading.");
      return;
    }

    setLoading(true);
    setNotice("");
    setUploadError(null);
    setSkippedDuplicates([]);
    try {
      const result = await WeightDisputeService.upload(file);
      setNotice(
        `Processed ${result.processedRows} of ${result.totalRows} rows. ${result.eligibleRows} eligible for dispute; ${result.duplicateCount} duplicate rows skipped.`,
      );
      setSkippedDuplicates(result.duplicateEntries);
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      await loadHistory();
    } catch (error) {
      // The API reports row and column details when an upload has invalid input.
      if (axios.isAxiosError(error)) {
        const data = error.response?.data as UploadError | undefined;
        setUploadError(data ?? { message: "Upload failed. Please try again." });
      } else {
        setUploadError({ message: "Upload failed. Please try again." });
      }
    } finally {
      setLoading(false);
    }
  }

  async function downloadReport() {
    if (!startDate || !endDate) {
      setNotice("Choose both dates before generating the report.");
      return;
    }
    if (startDate > endDate) {
      setNotice("The start date must be on or before the end date.");
      return;
    }

    setLoading(true);
    setNotice("");
    try {
      const response = await WeightDisputeService.report(startDate, endDate);
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement("a");
      link.href = url;
      link.download = `weight-dispute-${startDate}-to-${endDate}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      setNotice("Your dispute report has been downloaded.");
    } catch (error) {
      let message = "Report generation failed. Check the date range and try again.";
      if (axios.isAxiosError(error)) {
        const responseData = error.response?.data;
        if (responseData instanceof Blob) {
          try {
            const body = JSON.parse(await responseData.text());
            message = body.message ?? message;
          } catch {
            // Keep the friendly fallback if the server response is not JSON.
          }
        } else if (typeof responseData?.message === "string") {
          message = responseData.message;
        }
      }
      setNotice(message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-7">
      <section className="overflow-hidden rounded-2xl bg-gradient-to-r from-slate-950 via-slate-900 to-blue-950 p-6 text-white shadow-sm sm:p-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="max-w-2xl">
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-blue-100">
              <Scale size={14} /> Carrier reconciliation
            </div>
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Weight Dispute</h1>
            <p className="mt-2 text-sm leading-6 text-slate-300 sm:text-base">
              Validate carrier files, skip duplicate AWBs, and export shipments where the carrier used a higher weight.
            </p>
          </div>
          <div className="hidden h-20 w-20 items-center justify-center rounded-2xl border border-white/10 bg-white/5 sm:flex">
            <FileSpreadsheet size={38} className="text-blue-200" />
          </div>
        </div>
      </section>

      {notice && (
        <div role="status" className="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-blue-700" />
          <p>{notice}</p>
        </div>
      )}

      {uploadError && (
        <section role="alert" className="rounded-xl border border-red-200 bg-red-50 p-5 text-red-950">
          <div className="flex items-start gap-3">
            <AlertCircle size={19} className="mt-0.5 shrink-0 text-red-700" />
            <div className="min-w-0">
              <h2 className="font-semibold">Upload stopped. Fix the listed cells and try again.</h2>
              <p className="mt-1 text-sm">{uploadError.message}</p>
              {uploadError.errors?.length ? (
                <ul className="mt-3 max-h-64 list-inside list-disc space-y-1 overflow-auto text-sm">
                  {uploadError.errors.map((item, index) => (
                    <li key={`${item.row}-${item.column}-${index}`}>
                      <strong>Row {item.row}, {item.column}:</strong> {item.message}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </div>
        </section>
      )}

      {skippedDuplicates.length > 0 && (
        <section className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-amber-950">
          <div className="flex items-start gap-3">
            <AlertCircle size={19} className="mt-0.5 shrink-0 text-amber-700" />
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold">Duplicate AWBs skipped</h2>
              <p className="mt-1 text-sm">Unique rows continued processing. These rows were not added again.</p>
              <ul className="mt-3 max-h-56 list-inside list-disc space-y-1 overflow-auto text-sm">
                {skippedDuplicates.map((item, index) => (
                  <li key={`${item.row}-${item.awb}-${index}`}>
                    <strong>Row {item.row} · {item.carrierName} · AWB {item.awb}:</strong> {item.reason}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}

      <div className="grid gap-6 xl:grid-cols-[1.05fr_0.95fr]">
        <section className={`${cardClass} p-5 sm:p-6`}>
          <div className="mb-5 flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
              <UploadCloud size={21} />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Upload carrier file</h2>
              <p className="mt-1 text-sm text-slate-500">Choose an Excel workbook to validate and process.</p>
            </div>
          </div>

          <label htmlFor="weight-dispute-file" className="mb-2 block text-sm font-medium text-slate-700">Excel file</label>
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 transition hover:border-blue-400 hover:bg-blue-50/40">
            <input
              ref={fileInputRef}
              id="weight-dispute-file"
              type="file"
              accept=".xlsx,.xls"
              disabled={loading}
              onChange={(event) => selectFile(event.target.files?.[0])}
              className="block w-full cursor-pointer text-sm text-slate-600 file:mr-4 file:rounded-lg file:border-0 file:bg-white file:px-4 file:py-2.5 file:text-sm file:font-semibold file:text-slate-700 file:shadow-sm hover:file:text-blue-700 disabled:cursor-not-allowed"
            />
            {file ? (
              <p className="mt-3 truncate text-sm font-medium text-slate-800">Selected: {file.name}</p>
            ) : (
              <p className="mt-3 text-xs text-slate-500">Excel workbooks only · .xlsx or .xls</p>
            )}
          </div>

          <div className="mt-5 rounded-xl border border-slate-100 bg-slate-50/80 p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Required columns</h3>
            <p className="mt-2 text-sm leading-6 text-slate-700">
              Carrier Name, AWB, Date, Dead Weight, Volumetric Weight, Carrier Updated Weight
            </p>
            <div className="mt-3 grid gap-2 text-xs text-slate-600 sm:grid-cols-2">
              <p className="rounded-lg bg-white px-3 py-2"><strong className="text-slate-800">Date format:</strong> DD-MM-YYYY</p>
              <p className="rounded-lg bg-white px-3 py-2"><strong className="text-slate-800">Report weights:</strong> grams</p>
            </div>
            <p className="mt-3 text-xs leading-5 text-slate-500">
              Delhivery and XB/Xpressbees values are read as grams. DTDC values in kilograms are multiplied by 1,000. Duplicate AWBs are skipped and shown after processing.
            </p>
          </div>

          <div className="mt-5 flex justify-end">
            <button
              onClick={uploadFile}
              disabled={loading || !file}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-200 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              <UploadCloud size={17} /> {loading ? "Processing workbook…" : "Upload and validate"}
            </button>
          </div>
        </section>

        <section className={`${cardClass} p-5 sm:p-6`}>
          <div className="mb-5 flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
              <Download size={21} />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Generate dispute report</h2>
              <p className="mt-1 text-sm text-slate-500">Filter by shipment date and download eligible records.</p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="weight-dispute-start" className="mb-2 block text-sm font-medium text-slate-700">From date</label>
              <input id="weight-dispute-start" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} className={inputClass} />
            </div>
            <div>
              <label htmlFor="weight-dispute-end" className="mb-2 block text-sm font-medium text-slate-700">To date</label>
              <input id="weight-dispute-end" type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} className={inputClass} />
            </div>
          </div>

          {startDate && endDate && startDate > endDate && (
            <p className="mt-3 text-sm text-red-700">The start date must be on or before the end date.</p>
          )}

          <div className="mt-5 rounded-xl border border-indigo-100 bg-indigo-50/70 p-4">
            <p className="text-sm font-medium text-indigo-950">Report includes</p>
            <p className="mt-1 text-sm leading-6 text-indigo-900/80">Carrier Name, AWB, Date, Client Declared Weight, and Updated Weight.</p>
            <p className="mt-2 text-xs text-indigo-900/70">Only eligible records from all uploaded batches in this date range are included.</p>
          </div>

          <div className="mt-5 flex justify-end">
            <button
              onClick={downloadReport}
              disabled={loading || !startDate || !endDate || startDate > endDate}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-slate-900 px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 focus:outline-none focus:ring-4 focus:ring-slate-200 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              <Download size={17} /> {loading ? "Preparing…" : "Download dispute Excel"}
            </button>
          </div>
        </section>
      </div>

      <section className={`${cardClass} overflow-hidden`}>
        <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-700"><Clock3 size={20} /></div>
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Upload history</h2>
              <p className="text-sm text-slate-500">Successfully processed batches</p>
            </div>
          </div>
          <button onClick={() => void loadHistory()} disabled={historyLoading} className="inline-flex h-9 items-center justify-center gap-2 self-start rounded-lg border border-slate-200 px-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 sm:self-auto">
            <RefreshCw size={15} className={historyLoading ? "animate-spin" : ""} /> Refresh
          </button>
        </div>

        {historyLoading ? (
          <div className="space-y-3 p-5 sm:p-6" aria-label="Loading upload history">
            <div className="h-4 w-1/3 animate-pulse rounded bg-slate-100" />
            <div className="h-10 animate-pulse rounded-lg bg-slate-50" />
            <div className="h-10 animate-pulse rounded-lg bg-slate-50" />
          </div>
        ) : history.length === 0 ? (
          <div className="px-5 py-10 text-center sm:px-6">
            <FileSpreadsheet size={28} className="mx-auto text-slate-300" />
            <p className="mt-3 text-sm font-medium text-slate-700">No processed files yet</p>
            <p className="mt-1 text-sm text-slate-500">Your successful uploads will appear here.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3 sm:px-6">File</th>
                  <th className="px-5 py-3">Uploaded</th>
                  <th className="px-5 py-3">Rows saved</th>
                  <th className="px-5 py-3">Eligible</th>
                  <th className="px-5 py-3 sm:pr-6">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {history.map((batch) => (
                  <tr key={batch.id} className="transition hover:bg-slate-50/70">
                    <td className="max-w-72 truncate px-5 py-4 font-medium text-slate-900 sm:px-6" title={batch.fileName}>{batch.fileName}</td>
                    <td className="whitespace-nowrap px-5 py-4 text-slate-600">{new Date(batch.createdAt).toLocaleString()}</td>
                    <td className="px-5 py-4 tabular-nums text-slate-700">{batch.totalRows}</td>
                    <td className="px-5 py-4 tabular-nums font-semibold text-emerald-700">{batch.eligibleRows}</td>
                    <td className="px-5 py-4 sm:pr-6"><span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">{batch.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
