// Gathers one lot's, one farmer's or the stock's records from the phone and
// hands them to documents.ts, then makes the PDF or the Excel file.

import {
  getContainersForFarmer,
  getContainersForPallet,
  getFarmerById,
  getLot,
  getMaterialMovesSince,
  getMaterials,
  getLotsForFarmer,
  getPalletLinesForFarmer,
  getPalletLinesForLot,
  getQcForLot,
  getSetting,
  getStockGroups,
  getLotsTogether,
  getSurveysForFarmer,
  getFarmVisits,
  getLabSamples,
  getGatePass, getLotPlan,
  getSlipCheckRows,
  getAllFarmers,
} from './db';
import { docHtml, docSheet, type Doc } from './docLayout';
import { farmerDoc, lotDoc, materialsDoc, stockDoc } from './documents';
import { formatTimestamp } from './format';
import { sharePdf } from './packingList';
import { safeFileName, shareFile, XLSX_UTI } from './share';
import { workbook, XLSX_MIME } from './xlsx';
import { currentSample } from './labSample';
import { gatePassDoc } from './gatePass';
import { finalSlipDoc, type Plot } from './plotEnd';
import { checkSlips } from './slipCheck';
import { paperTitle, slipPairHtml, type T } from './weightSlipPaper';
import { visitLogDoc, type VisitEntry } from './visitLog';
import { samplingDoc } from './samplingSheet';
import type { ContainerRow, FieldSurveyWithFarmer, GatePassRecord, LabSampleRecord } from './types';

export type DocKind = 'pdf' | 'xlsx';

async function heading() {
  return { company: await getSetting<string>('company', 'VineTrace'), made: `Made ${formatTimestamp(new Date().toISOString())}` };
}

async function send(doc: Doc, kind: DocKind) {
  const name = safeFileName(doc.title);
  if (kind === 'pdf') await sharePdf(docHtml(doc), name);
  else await shareFile(`${name}.xlsx`, workbook([docSheet(doc)]), XLSX_MIME, XLSX_UTI);
}

function unique(lists: ContainerRow[][]): ContainerRow[] {
  const seen = new Set<string>();
  return lists.flat().filter((c) => !seen.has(c.dispatch_id) && !!seen.add(c.dispatch_id));
}

export async function exportLotDoc(inwardLotId: string, kind: DocKind): Promise<boolean> {
  const lot = await getLot(inwardLotId);
  if (!lot) return false;
  const [qc, lines] = await Promise.all([getQcForLot(inwardLotId), getPalletLinesForLot(inwardLotId)]);
  const containers = unique(await Promise.all([...new Set(lines.map((l) => l.pallet_id))].map((id) => getContainersForPallet(id))));
  const sample = lot.survey_id ? currentSample(await getLabSamples(lot.survey_id), lot.survey_id) : null;
  const pass = lot.harvest_id ? await getGatePass(lot.harvest_id) : null;
  await send(lotDoc({ lot, group: await getLotsTogether(inwardLotId), sample, pass, plan: await getLotPlan(inwardLotId), qc, lines, containers, ...(await heading()) }), kind);
  return true;
}

export async function exportFarmerDoc(farmerId: string, kind: DocKind): Promise<boolean> {
  const farmer = await getFarmerById(farmerId);
  if (!farmer) return false;
  const [surveys, visits, lots, lines, containers] = await Promise.all([
    getSurveysForFarmer(farmerId),
    getFarmVisits(farmerId),
    getLotsForFarmer(farmerId),
    getPalletLinesForFarmer(farmerId),
    getContainersForFarmer(farmerId),
  ]);
  const ids = new Set(surveys.map((x) => x.survey_id));
  const samples = (await getLabSamples()).filter((x) => ids.has(x.survey_id));
  await send(farmerDoc({ farmer, surveys, visits, samples, lots, lines, containers, ...(await heading()) }), kind);
  return true;
}

/** The lab's sampling instructions for one farm, as a PDF. */
export async function exportSamplingSheet(survey: FieldSurveyWithFarmer, sample: LabSampleRecord | null): Promise<void> {
  const doc = samplingDoc(survey, sample, await heading());
  await sharePdf(docHtml(doc), safeFileName(doc.title), true);
}

/** One truck's gate pass, as a PDF. */
export async function exportGatePass(farm: FieldSurveyWithFarmer, pass: GatePassRecord): Promise<void> {
  const doc = gatePassDoc(farm, pass, await heading());
  await sharePdf(docHtml(doc), safeFileName(`${doc.title}, ${farm.farmer_full_name}`), true);
}

/** One weight slip, two copies on one page. */
export async function exportSlipPair(inwardLotId: string, withRate: boolean, t: T): Promise<void> {
  const [rows, farmers] = await Promise.all([getSlipCheckRows(), getAllFarmers()]);
  const slip = checkSlips(rows, farmers, false).find((r) => r.inward_lot_id === inwardLotId);
  if (!slip) return;
  const { company } = await heading();
  await sharePdf(slipPairHtml(slip, { company, withRate }, t), safeFileName(`${paperTitle(slip, t)}, ${slip.farmer?.full_name ?? ''}`), true);
}

/** A plot's final slip, as a PDF. */
export async function exportFinalSlip(plot: Plot, withRate: boolean, t: T): Promise<void> {
  const doc = finalSlipDoc(plot, { ...(await heading()), made: t('end.made', { date: formatTimestamp(new Date().toISOString()) }), withRate }, t);
  await sharePdf(docHtml(doc), safeFileName(doc.title), true);
}

/** The farm visits listed on the screen. */
export async function exportVisitLog(log: VisitEntry[], who: string | null, days: { from: string; to: string | null }, kind: DocKind): Promise<void> {
  await send(visitLogDoc(log, { who, days, ...(await heading()) }), kind);
}

/** Lots received since `sinceIso` (null: all). */
export async function exportStockDoc(sinceIso: string | null, label: string, kind: DocKind): Promise<boolean> {
  const groups = await getStockGroups(sinceIso ?? '0000');
  if (groups.length === 0) return false;
  await send(stockDoc({ groups, label, ...(await heading()) }), kind);
  return true;
}

/** Packing material stock now, and its moves since `sinceIso` (null: all). */
export async function exportMaterialsDoc(sinceIso: string | null, label: string, kind: DocKind): Promise<boolean> {
  const [materials, moves] = await Promise.all([getMaterials(), getMaterialMovesSince(sinceIso)]);
  if (materials.length === 0) return false;
  await send(materialsDoc({ materials, moves, sinceIso, label, ...(await heading()) }), kind);
  return true;
}
