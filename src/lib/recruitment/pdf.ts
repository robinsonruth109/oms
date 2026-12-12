import { existsSync } from "fs";
import { readFile } from "fs/promises";
import path from "path";
import { formatBangladeshDate } from "@/lib/bangladesh-time";
import { getRoleDuties } from "./role-duties";
import { getDocumentBranding, type DocumentBrandingConfig } from "./branding";
import type { SignatureImages, SignatureRole } from "./signature-types";

export type EmploymentPdfProfile = {
  user: { name: string; username: string; role: string };
  fatherName: string;
  address: string;
  phone: string;
  nidNumber: string;
  designation: string;
  baseSalary: number;
  probationRequired: boolean;
  probationCompensation: number;
  probationStartDate: Date;
  probationEndDate: Date;
  dutyStartTime: string;
  workOffDeadline: string;
  eveningBreakMinutes: number;
  permanentJoinDate: Date | null;
  agreementStartDate: Date | null;
  agreementEndDate: Date | null;
  earlyExitSettlementLimit: number;
  terminationDate: Date | null;
  terminationReason: string | null;
};

type DocumentBlock = {
  title: string;
  subtitle?: string;
  bodyHtml: string;
  witness?: boolean;
};

function normalizeText(value: unknown) {
  return String(value ?? "").normalize("NFC");
}

function escapeHtml(value: unknown) {
  return normalizeText(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function money(value: number) {
  return `Tk ${Number(value || 0).toLocaleString("en-BD", {
    maximumFractionDigits: 2,
  })}`;
}

function identityHtml(profile: EmploymentPdfProfile) {
  const rows = [
    ["নাম", profile.user.name],
    ["পিতার নাম", profile.fatherName],
    ["পদবি", profile.designation],
    ["মোবাইল", profile.phone],
    ["জাতীয় পরিচয়পত্র", profile.nidNumber],
    ["ঠিকানা", profile.address],
  ];

  return `
    <div class="identity">
      ${rows
        .map(
          ([label, value]) => `
            <div class="identity-row">
              <div class="identity-label">${escapeHtml(label)}:</div>
              <div class="identity-value">${escapeHtml(value || "-")}</div>
            </div>`,
        )
        .join("")}
    </div>
  `;
}

function paragraph(text: string) {
  return `<p>${escapeHtml(text)}</p>`;
}

function clauses(items: string[]) {
  return `<div class="clauses">${items.map((item) => paragraph(item)).join("")}</div>`;
}

function roleDutiesHtml(role: string) {
  const template = getRoleDuties(role);
  if (!template) return paragraph("নির্দিষ্ট পদের দায়িত্ব কর্তৃপক্ষের লিখিত নির্দেশনা অনুযায়ী নির্ধারিত হবে।");
  return '<div class="role-duties"><h3>পদভিত্তিক কাজ ও দায়িত্ব (' + escapeHtml(template.label) + ')</h3><ol>' + template.duties.map(item => '<li>' + escapeHtml(item) + '</li>').join("") + '</ol></div>';
}

function signatures(profile: EmploymentPdfProfile, includeWitness = false, images: SignatureImages = {}) {
  const slots: Array<{role:SignatureRole;label:string;name:string}> = [
    {role:"EMPLOYEE",label:"কর্মীর স্বাক্ষর",name:profile.user.name},
    {role:"CMO",label:"CMO-এর স্বাক্ষর",name:"Abdullah Al Sabbir"},
    {role:"PROPRIETOR",label:"প্রোপ্রাইটরের স্বাক্ষর",name:"আবদুল্লাহ আল আজাদ"},
    ...(includeWitness ? [{role:"WITNESS" as const,label:"সাক্ষীর স্বাক্ষর",name:""}] : []),
  ];
  return `<div class="signatures ${includeWitness ? "four" : "three"}">${slots.map(slot=>{
    const image=images[slot.role];
    return `<div class="signature">
      <div class="signature-image">${image ? `<img src="${escapeHtml(image.data)}" alt="Authorized signature image" />` : ""}</div>
      <div class="signature-line"></div>
      <div class="signature-label">${escapeHtml(slot.label)}</div>
      <div class="signature-detail">নাম: ${escapeHtml(image?.name || slot.name || "........................")}</div>
      <div class="signature-detail">তারিখ: ${escapeHtml(image?.signatureDate ? image.signatureDate.split("-").reverse().join("/") : "........................")}</div>
    </div>`;
  }).join("")}</div>`;
}

function documentHtml(profile: EmploymentPdfProfile, block: DocumentBlock, branding: DocumentBrandingConfig, images: SignatureImages) {
  return `
    <section class="document-page">
      <header class="office-header">
        <div class="office-brand ${branding.useLogo && branding.logoData ? "has-logo" : "text-brand"}">
          ${branding.useLogo && branding.logoData ? `<img class="brand-logo" src="${escapeHtml(branding.logoData)}" alt="Trendy Deals BD" />` : `<div class="brand-name">Trendy Deals BD</div>`}
          <div class="brand-details">
            <div class="brand-meta proprietor">প্রোপ্রাইটর: আবদুল্লাহ আল আজাদ</div>
            <div class="brand-meta">Phone: 01712969880</div>
            <div class="brand-meta">Authorized by CMO Abdullah Al Sabbir</div>
          </div>
        </div>
        <div class="document-heading">
          <div class="document-title">${escapeHtml(block.title)}</div>
          ${block.subtitle ? `<div class="document-subtitle">${escapeHtml(block.subtitle)}</div>` : ""}
        </div>
      </header>
      <div class="header-rule"></div>

      ${identityHtml(profile)}

      <div class="identity-rule"></div>
      <main class="document-body">
        ${block.bodyHtml}
      </main>

      ${signatures(profile, Boolean(block.witness), images)}
    </section>
  `;
}

async function fontDataUri() {
  const fontPath = path.join(
    process.cwd(),
    "public",
    "fonts",
    "NotoSansBengali-Regular.ttf",
  );
  const font = await readFile(fontPath);
  return `data:font/ttf;base64,${font.toString("base64")}`;
}

function watermarkHtml(branding: DocumentBrandingConfig) {
  if (!branding.watermarkEnabled) return "";
  const logo = branding.logoData && branding.watermarkType !== "TEXT" ? '<span class="watermark-logo"></span>' : "";
  const label = branding.watermarkType !== "LOGO" || !logo ? '<span>Trendy Deals BD</span>' : "";
  const tile = logo + label;
  return '<div class="page-watermark" aria-hidden="true"' + (logo ? ' style="--watermark-logo:url(\'' + escapeHtml(branding.logoData) + '\')"' : "") + '>' + Array.from({length:48},(_,i)=>'<div class="watermark-cell">' + (logo && label && i%2===0 ? logo : logo && label ? label : tile) + '</div>').join("") + '</div>';
}
async function buildHtml(profile: EmploymentPdfProfile, blocks: DocumentBlock[], images: SignatureImages = {}) {
  const [fontUri, branding] = await Promise.all([fontDataUri(), getDocumentBranding()]);
  return `<!doctype html>
<html lang="bn">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <style>
    @font-face {
      font-family: "Noto Sans Bengali Local";
      src: url("${fontUri}") format("truetype");
      font-weight: 100 900;
      font-style: normal;
      font-display: block;
    }

    @page {
      size: A4 portrait;
      margin: 13mm 13mm 17mm;
    }

    * { box-sizing: border-box; }

    html, body {
      margin: 0;
      padding: 0;
      background: #fff;
      color: #111827;
      font-family: "Noto Sans Bengali Local", "Noto Sans Bengali", sans-serif;
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }

    body {
      font-size: 12.4px;
      line-height: 1.62;
    }

    .document-page {
      width: auto;
      padding: 0;
      break-after: page;
      page-break-after: always;
      position: relative;
      background: transparent;
      z-index: 1;
    }

    .page-watermark { position: fixed; inset: 0; z-index: 0; pointer-events: none; display: grid; grid-template-columns: repeat(4, 1fr); grid-template-rows: repeat(12, 1fr); opacity: .045; overflow: hidden; }
    .watermark-cell { display:flex; align-items:center; justify-content:center; transform:rotate(-26deg); gap:2mm; color:#24384d; font: 700 10px Arial,sans-serif; white-space:nowrap; }
    .watermark-logo { display:block; width:24mm; height:10mm; background-image:var(--watermark-logo); background-position:center; background-repeat:no-repeat; background-size:contain; }
    .brand-logo { display:block; flex:0 0 32mm; width:32mm; height:19mm; object-fit:contain; object-position:center; margin:0; }
    .signatures { background:white; }

    .document-page:last-child {
      break-after: auto;
      page-break-after: auto;
    }

    .office-header {
      display: grid;
      grid-template-columns: minmax(0, 61fr) minmax(0, 39fr);
      align-items: center;
      gap: 5mm;
      break-inside: avoid;
      background: white;
    }

    .office-brand { min-width:0; }
    .office-brand.has-logo { display:flex; align-items:center; gap:3mm; }
    .brand-details { min-width:0; }
    .text-brand .brand-details { margin-top: 2mm; }

    .brand-name {
      font-family: Arial, Helvetica, sans-serif;
      font-size: 25px;
      line-height: 1.1;
      font-weight: 700;
      color: #17283c;
      letter-spacing: .1px;
    }

    .brand-meta {
      font-family: Arial, Helvetica, sans-serif;
      color: #64748b;
      font-size: 11px;
      line-height: 1.35;
      margin: 0 0 1mm;
      overflow-wrap: anywhere;
    }

    .brand-meta.proprietor { font-family: "Noto Sans Bengali Local", sans-serif; font-weight: 600; color: #17283c; }

    .document-heading {
      min-width: 0;
      text-align: right;
      padding: 0;
    }

    .document-title {
      font-size: 19px;
      line-height: 1.25;
      font-weight: 700;
      color: #111827;
      white-space: normal;
    }

    .document-subtitle {
      margin-top: 3px;
      font-family: Arial, Helvetica, sans-serif;
      font-size: 11px;
      line-height: 1.4;
      color: #64748b;
    }

    .header-rule,
    .identity-rule {
      height: 1px;
      background: #aab9c6;
    }

    .header-rule {
      margin: 3mm 0 3mm;
      height: 2px;
      background: #253b52;
    }

    .identity {
      margin: 0;
      padding: 3mm 4mm;
      border: 1px solid #d6dee6;
      background: #f6f8fa;
      border-radius: 2mm;
      break-inside: avoid;
    }

    .identity-row {
      display: grid;
      grid-template-columns: 39mm minmax(0, 1fr);
      gap: 3mm;
      align-items: start;
      min-height: 6.2mm;
      break-inside: avoid;
    }

    .identity-label {
      color: #64748b;
      font-size: 12px;
    }

    .identity-value {
      color: #111827;
      font-size: 12px;
      overflow-wrap: anywhere;
    }

    .identity-rule {
      margin: 4mm 5mm 4mm;
    }

    .document-body {
      margin: 0;
      font-size: 13px;
      line-height: 1.68;
      color: #111827;
      text-align: left;
    }

    .document-body p {
      margin: 0 0 4.2mm 0;
      orphans: 3;
      widows: 3;
    }

    .role-duties { margin: 0 0 3mm; break-inside: avoid; }
    .role-duties h3 { font-size: 13px; margin: 0 0 1mm; }
    .role-duties ol { padding-inline-start: 6mm; margin: 0; font-size: 12px; line-height: 1.52; }
    .role-duties li { margin-bottom: 1mm; }
    .document-page:has(.role-duties) .document-body p { margin-bottom: 3mm; font-size: 13px; line-height: 1.65; }
    .document-page:has(.role-duties) .signatures { margin-top: 9mm; }

    .clauses p { margin-bottom: 3.5mm; }
    .document-body h3 { color: #17283c; font-size: 14px; margin: 4mm 0 2mm; break-after: avoid; }
    .document-body .term { margin-bottom: 3mm; break-inside: avoid; }
    .term h3 { margin: 0 0 1mm; font-size: 13px; }
    .term p { margin: 0 0 2mm; }
    .signature-detail { font-size: 10px; margin-top: 2mm; color: #374151; }
    .document-body .subject { border-left: 3px solid #253b52; padding: 2mm 3mm; background: #f6f8fa; font-weight: 700; margin: 3mm 0 4mm; }
    .document-body .terms-table { width:100%; border-collapse:collapse; margin: 3mm 0 4mm; break-inside:avoid; font-size:12px; }
    .terms-table td { border:1px solid #d6dee6; padding:2mm 3mm; vertical-align:top; overflow-wrap:anywhere; }
    .terms-table td:first-child { background:#f6f8fa; width:36%; font-weight:600; }

    .signatures {
      display: grid;
      gap: 8mm;
      margin: 8mm 5mm 0;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .signatures.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .signatures.three { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .signatures.four { grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 5mm; }
    .signature-image { height: 15mm; display:flex; align-items:center; justify-content:flex-start; }
    .signature-image img { max-width:100%; max-height:15mm; object-fit:contain; }
    .signature-detail { overflow-wrap:anywhere; }

    .signature-line {
      border-top: 1px solid #cbd5e1;
      height: 5mm;
    }

    .signature-label {
      color: #64748b;
      font-size: 11px;
    }

    @media print {
      .document-page {
        overflow: visible;
      }
    }
  </style>
</head>
<body>
  ${watermarkHtml(branding)}
  ${blocks.map((block) => documentHtml(profile, block, branding, images)).join("\n")}
</body>
</html>`;
}

function resolveChromiumPath() {
  const candidates = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    process.env.CHROME_BIN,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
  ].filter(Boolean) as string[];

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

const CHROME_ARGS = [
  "--no-sandbox",
  "--disable-setuid-sandbox",
  "--disable-dev-shm-usage",
  "--disable-gpu",
  "--disable-software-rasterizer",
  "--renderer-process-limit=2",
  "--no-first-run",
  "--disable-background-networking",
  "--disable-background-timer-throttling",
  "--disable-backgrounding-occluded-windows",
  "--disable-breakpad",
  "--disable-crash-reporter",
  "--disable-component-update",
  "--disable-default-apps",
  "--disable-extensions",
  "--disable-features=Translate,BackForwardCache,MediaRouter,OptimizationHints",
  "--disable-sync",
  "--metrics-recording-only",
  "--mute-audio",
] as const;

let sharedBrowser: any = null;
let sharedBrowserPromise: Promise<any> | null = null;
let pdfJobTail: Promise<void> = Promise.resolve();

function isSpawnEagain(error: unknown) {
  if (!(error instanceof Error)) return false;
  const withCode = error as Error & { code?: string };
  return withCode.code === "EAGAIN" || /\bEAGAIN\b/i.test(error.message);
}

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function launchBrowser(puppeteer: any, executablePath: string) {
  let lastError: unknown;

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await puppeteer.launch({
        executablePath,
        headless: true,
        timeout: 60000,
        args: [...CHROME_ARGS],
      });
    } catch (error) {
      lastError = error;
      if (!isSpawnEagain(error) || attempt === 3) throw error;
      await sleep(attempt * 750);
    }
  }

  throw lastError;
}

async function getBrowser(puppeteer: any, executablePath: string) {
  if (sharedBrowser?.connected) return sharedBrowser;

  if (!sharedBrowserPromise) {
    sharedBrowserPromise = launchBrowser(puppeteer, executablePath)
      .then((browser) => {
        sharedBrowser = browser;
        browser.on("disconnected", () => {
          if (sharedBrowser === browser) sharedBrowser = null;
        });
        return browser;
      })
      .finally(() => {
        sharedBrowserPromise = null;
      });
  }

  return sharedBrowserPromise;
}

async function runPdfJob<T>(job: () => Promise<T>): Promise<T> {
  const previous = pdfJobTail;
  let release!: () => void;
  pdfJobTail = new Promise<void>((resolve) => {
    release = resolve;
  });

  await previous;
  try {
    return await job();
  } finally {
    release();
  }
}

async function renderPdf(html: string) {
  const executablePath = resolveChromiumPath();
  if (!executablePath) {
    throw new Error(
      "Recruitment PDF generation failed: Chromium/Chrome executable not found. Set PUPPETEER_EXECUTABLE_PATH.",
    );
  }

  const puppeteer = (await import("puppeteer-core")).default;

  return runPdfJob(async () => {
    const browser = await getBrowser(puppeteer, executablePath);
    let page: any = null;

    try {
      page = await browser.newPage();
      await page.setViewport({ width: 794, height: 1123, deviceScaleFactor: 1 });
      await page.setContent(html, { waitUntil: "load", timeout: 60000 });
      await page.evaluate(async () => {
        if (document.fonts?.ready) await document.fonts.ready;
      });
      await page.emulateMediaType("print");

      return await page.pdf({
        format: "A4",
        printBackground: true,
        preferCSSPageSize: true,
        margin: { top: "13mm", right: "13mm", bottom: "17mm", left: "13mm" },
        displayHeaderFooter: true,
        headerTemplate: "<span></span>",
        footerTemplate: '<div style="width:100%;margin:0 13mm;border-top:1px solid #d6dee6;padding-top:5px;font:9px Arial;color:#526478;display:flex;justify-content:space-between"><span>Trendy Deals BD | HR Documents</span><span>Page <span class="pageNumber"></span> / <span class="totalPages"></span></span></div>',
      });
    } finally {
      if (page && !page.isClosed()) {
        await page.close().catch(() => undefined);
      }
    }
  });
}

export async function createProbationPacket(profile: EmploymentPdfProfile, images: SignatureImages = {}) {
  if (!profile.probationRequired) throw new Error("Probation documents are not applicable to direct recruitment.");
  const blocks: DocumentBlock[] = [
    {
      title: "১৫ দিনের প্রাথমিক নিয়োগপত্র",
      subtitle: `${formatBangladeshDate(profile.probationStartDate)} - ${formatBangladeshDate(profile.probationEndDate)}`,
      bodyHtml: [
        `প্রিয় ${profile.user.name}, Trendy Deals BD-এ ${profile.designation} পদে আপনাকে ১৫ দিনের প্রাথমিক মূল্যায়ন/শিক্ষানবিশ পর্যায়ে নিয়োগ প্রদান করা হলো। এই সময়কাল ${formatBangladeshDate(profile.probationStartDate)} থেকে ${formatBangladeshDate(profile.probationEndDate)} পর্যন্ত কার্যকর থাকবে।`,
        `স্থায়ী নিয়োগের জন্য প্রস্তাবিত মূল বেতন ${money(profile.baseSalary)}। প্রাথমিক সময়ের নির্ধারিত ভাতা/পারিশ্রমিক ${money(profile.probationCompensation)}; তবে প্রযোজ্য আইন অনুযায়ী কোনো মজুরি, ভাতা বা অন্য পাওনা প্রদেয় হলে আইনই অগ্রাধিকার পাবে।`,
        profile.user.role==="CLEANING_STAFF" ? "পরিচ্ছন্নতা কর্মীর জন্য OMS-এ হাজিরা ও Work Off পাঞ্চ বাধ্যতামূলক নয়। নির্ধারিত কাজ, কর্মঘণ্টা, বিরতি ও আইনগত ছুটির নিয়ম বহাল থাকবে।" : `কর্মীকে তার নির্ধারিত দায়িত্বের পাশাপাশি অফিসের যুক্তিসঙ্গত ও বৈধ প্রয়োজনে অর্পিত অন্যান্য কাজে সহযোগিতা করতে হবে। দৈনিক কাজের সময়, বিরতি, সাপ্তাহিক ছুটি ও অতিরিক্ত কাজ প্রযোজ্য আইন, প্রকাশিত রোস্টার এবং কোম্পানির নীতিমালা অনুযায়ী পরিচালিত হবে। OMS-এ দৈনিক Work Off সর্বোচ্চ ${profile.workOffDeadline} এর মধ্যে সম্পন্ন করতে হবে, যদি না অনুমোদিত রোস্টার বা দায়িত্ব ভিন্ন কিছু নির্ধারণ করে।`,
        profile.user.role==="CLEANING_STAFF" ? "কর্মীর নির্ধারিত বিরতি ও ছুটির অধিকার বহাল থাকবে। কেবল পাঞ্চ না করার জন্য কোনো বেতন কর্তন হবে না।" : `সান্ধ্য বিরতির নির্ধারিত সময় ${profile.eveningBreakMinutes} মিনিট। দেরিতে উপস্থিতি, অনুমোদন ছাড়া অনুপস্থিতি বা বিরতির সময় অতিক্রম করলে তা উপস্থিতি লঙ্ঘন হিসেবে নথিভুক্ত হতে পারে। কোনো আর্থিক কর্তন বা জরিমানা কেবল প্রযোজ্য আইন ও অনুমোদিত নীতিমালা অনুসারে করা যাবে।`,
        `এই ১৫ দিনের শেষে উভয় পক্ষ কাজের উপযোগিতা, আচরণ, গোপনীয়তা রক্ষা, উপস্থিতি ও পারফরম্যান্স বিবেচনা করবে। সন্তোষজনক হলে স্থায়ী নিয়োগের জন্য পৃথক যোগদানপত্র, নিয়োগপত্র ও চুক্তি প্রদান করা হবে; অন্যথায় প্রযোজ্য আইন ও নীতিমালা অনুযায়ী সম্পর্ক সমাপ্ত করা যেতে পারে।`,
      ]
        .map(paragraph)
        .join("") + roleDutiesHtml(profile.user.role),
    },
    {
      title: "১৫ দিনের গোপনীয়তা ও দায়িত্ব চুক্তি",
      subtitle: "Trendy Deals BD",
      witness: true,
      bodyHtml: clauses([
        "১. কর্মী সততা, শৃঙ্খলা ও দায়িত্বশীলতার সঙ্গে অর্পিত কাজ সম্পন্ন করবেন এবং অফিসের যুক্তিসঙ্গত ও বৈধ প্রয়োজন অনুযায়ী সহযোগিতা করবেন।",
        profile.user.role==="CLEANING_STAFF" ? "২. পরিচ্ছন্নতা কর্মীর দৈনিক OMS Attendance পাঞ্চ আবশ্যক নয়; অনুমোদিত রোস্টার ও ছুটির নিয়ম বহাল থাকবে।" : `২. উপস্থিতি, অফিস রোস্টার, অনুমোদিত বিরতি ও OMS Attendance-এর নিয়ম অনুসরণ করতে হবে। সান্ধ্য বিরতি ${profile.eveningBreakMinutes} মিনিটের বেশি হলে বা নির্ধারিত সময়ে উপস্থিত না হলে তা লঙ্ঘন হিসেবে নথিভুক্ত হতে পারে।`,
        "৩. গ্রাহকের নাম, ফোন নম্বর, ঠিকানা, অর্ডার, পেমেন্ট, কুরিয়ার, অভিযোগ বা অন্য কোনো গ্রাহক-তথ্য কেবল অনুমোদিত অফিসিয়াল কাজে ব্যবহার করা যাবে।",
        "৪. পণ্যের সোর্স, ক্রয়মূল্য, সরবরাহকারী, SKU, স্টক, বিজ্ঞাপন ডেটা, ব্যবসায়িক কৌশল, সফটওয়্যার লগইন, রিপোর্ট, ডাটাবেস বা অন্য কোনো সংবেদনশীল তথ্য কারও সঙ্গে শেয়ার, কপি, বিক্রি বা ব্যক্তিগত কাজে ব্যবহার করা যাবে না।",
        "৫. গোপনীয়তার বাধ্যবাধকতা চাকরির সময় এবং চাকরি/চুক্তি শেষ হওয়ার পরও প্রযোজ্য থাকবে, যতদিন তথ্যটি আইনসঙ্গতভাবে গোপনীয় থাকে।",
        "৬. অফিসের ডিভাইস, অ্যাকাউন্ট, পাসওয়ার্ড, নথি ও সম্পদ নিরাপদ রাখতে হবে এবং অনুমতি ছাড়া বহিরাগত ব্যক্তি বা ব্যক্তিগত প্ল্যাটফর্মে ব্যবহার করা যাবে না।",
        "৭. বেতন, দায়িত্ব বা পদে পরিবর্তন লিখিতভাবে জানানো হবে এবং প্রযোজ্য আইন ও পারস্পরিক চুক্তির সঙ্গে সামঞ্জস্য রেখে কার্যকর করা হবে।",
        "৮. কোনো শৃঙ্খলামূলক ব্যবস্থা, বেতন কর্তন, ক্ষতিপূরণ বা চাকরি সমাপ্তির ক্ষেত্রে প্রযোজ্য আইন, ন্যায়সংগত প্রক্রিয়া এবং কোম্পানির অনুমোদিত নীতিমালা অনুসরণ করা হবে।",
        "৯. ১৫ দিনের মূল্যায়ন শেষে স্থায়ী নিয়োগ স্বয়ংক্রিয় নয়; উভয় পক্ষের উপযোগিতা ও প্রযোজ্য আইন অনুযায়ী পরবর্তী সিদ্ধান্ত নেওয়া হবে।",
      ]),
    },
  ];

  return renderPdf(await buildHtml(profile, blocks, images));
}

function heading(text: string) {
  return '<h3>' + escapeHtml(text) + '</h3>';
}
function subject(text: string) {
  return '<p class="subject">' + escapeHtml(text) + '</p>';
}
function termsTable(rows: string[][]) {
  return '<table class="terms-table"><tbody>' + rows.map(([label,value]) => '<tr><td>' + escapeHtml(label) + '</td><td>' + escapeHtml(value) + '</td></tr>').join("") + '</tbody></table>';
}
function numberedTerms(items: Array<[string,string]>) {
  const digits = "০১২৩৪৫৬৭৮৯";
  return items.map(([title,body],i) => '<div class="term"><h3>' + escapeHtml(String(i+1).replace(/\d/g,d=>digits[Number(d)]) + '। ' + title) + '</h3>' + paragraph(body) + '</div>').join("");
}
export function buildPermanentDocumentBlocks(profile: EmploymentPdfProfile) {
  const joinDate = profile.permanentJoinDate || profile.agreementStartDate;
  if (!joinDate) throw new Error("Joining date is required for permanent appointment.");
  const contractStart = profile.agreementStartDate || joinDate;
  const contractEnd = profile.agreementEndDate;
  if (!contractEnd) throw new Error("Agreement end date is required.");
  const join = formatBangladeshDate(joinDate);
  const begin = formatBangladeshDate(contractStart);
  const finish = formatBangladeshDate(contractEnd);
  const salary = money(profile.baseSalary);
  const cleaningExempt = profile.user.role === "CLEANING_STAFF";
  const exemptPolicy = "পরিচ্ছন্নতা কর্মীর জন্য OMS-এ দৈনিক হাজিরা, বিরতি বা Work Off পাঞ্চ বাধ্যতামূলক নয়। কর্মরত সময়ের যোগ্য দিনগুলো বেতন হিসাবের জন্য স্বয়ংক্রিয়ভাবে উপস্থিত হিসেবে গণ্য হবে; অনুমোদিত বিনা বেতনের ছুটি বা কর্তৃপক্ষের যাচাইকৃত অনুপস্থিতি আলাদাভাবে হিসাব হবে। নির্ধারিত কর্মঘণ্টা, বিশ্রাম ও আইনগত ছুটির অধিকার বহাল থাকবে।";
  const workHours = cleaningExempt ? exemptPolicy : `নির্ধারিত Duty Start ${profile.dutyStartTime}; OMS Work Off রেকর্ডের সময়সীমা ${profile.workOffDeadline}। প্রকৃত কর্মঘণ্টা, বিরতি, সাপ্তাহিক ছুটি ও অতিরিক্ত কাজ প্রযোজ্য আইন এবং অনুমোদিত রোস্টার অনুযায়ী হবে। Work Off সময়সীমা নিজে থেকে অতিরিক্ত কাজের নির্দেশ নয়।`;
  const payroll = "মজুরি হিসাব সংশ্লিষ্ট ক্যালেন্ডার মাসে হবে এবং পরবর্তী মাসে প্রযোজ্য আইন নির্ধারিত সময়সীমার মধ্যে পরিশোধ করা হবে। উপস্থিতি, অনুমোদিত সশুল্ক ছুটি এবং অন্যান্য প্রাপ্য সুবিধা বেতন বিবরণীতে প্রতিফলিত হবে। অগ্রিম, ঋণ, আংশিক পরিশোধ ও আইনসম্মত কর্তন আলাদাভাবে নথিভুক্ত থাকবে।";
  const leave = "OMS-এ ছুটির আবেদন করতে হবে; জরুরি পরিস্থিতিতে যত দ্রুত সম্ভব কর্তৃপক্ষকে জানাতে হবে। অনুমোদিত Paid Leave-এর বেতন সংরক্ষিত থাকবে। Non-paid Leave কেবল আইন বা চুক্তির অধীনে সশুল্ক ছুটির অধিকার ক্ষুণ্ণ না করে অনুমোদন করা যাবে।";
  const duties = roleDutiesHtml(profile.user.role);
  const incrementPolicy = "কর্মীর কাজের দক্ষতা, কাজের মান ও নির্ভুলতা, উৎপাদনশীলতা, দায়িত্বশীলতা, সময়ানুবর্তিতা এবং পেশাগত উন্নতির মূল্যায়নের ভিত্তিতে বেতন বৃদ্ধি করা হবে। মূল্যায়নের ফলাফল অনুযায়ী কর্তৃপক্ষ বেতন বৃদ্ধির পরিমাণ ও কার্যকর তারিখ নির্ধারণ করে লিখিতভাবে জানাবে। আইনগতভাবে প্রাপ্য মজুরি বৃদ্ধি বা সুবিধা এই মূল্যায়নের ওপর নির্ভরশীল হবে না।";
  const resignationPolicy = "স্থায়ী কর্মী স্বেচ্ছায় চাকরি ছাড়তে চাইলে কাঙ্ক্ষিত শেষ কর্মদিবসের অন্তত ৬০ (ষাট) দিন, অর্থাৎ প্রায় দুই মাস আগে কর্তৃপক্ষকে লিখিত পদত্যাগের নোটিশ দেবেন। নোটিশে শেষ কর্মদিবস উল্লেখ করবেন এবং নোটিশকালীন সময়ে চলমান কাজ, নথি, অফিসের সম্পদ ও দায়িত্ব যথাযথভাবে হস্তান্তরে সহযোগিতা করবেন। প্রযোজ্য আইনে কম নোটিশকাল, নোটিশের পরিবর্তে মজুরির সমপরিমাণ অর্থ প্রদান বা অন্য কোনো বৈধ ব্যবস্থা অনুমোদিত থাকলে তা বহাল থাকবে। কর্তৃপক্ষ লিখিতভাবে সম্পূর্ণ বা আংশিক নোটিশ মওকুফ করতে পারবে।";
  const blocks: DocumentBlock[] = [
    {
      title: "যোগদানপত্র",
      subtitle: join,
      bodyHtml: paragraph("বরাবর: প্রোপ্রাইটর / অনুমোদিত প্রতিনিধি, Trendy Deals BD।") +
        subject("বিষয়: " + profile.designation + " পদে যোগদান ও দায়িত্ব গ্রহণ।") +
        paragraph(`মহোদয়, আমি ${profile.user.name}, প্রতিষ্ঠান কর্তৃক প্রদত্ত নিয়োগের শর্তাবলি বুঝে ${join} তারিখে ${profile.designation} পদে যোগদান করছি। আমার যোগদানের তথ্য, পরিচয় ও যোগাযোগের বিবরণ উপরে প্রদান করা হয়েছে।`) +
        termsTable([["যোগদানের কার্যকর তারিখ",join],["পদবি",profile.designation],["নির্ধারিত মাসিক মূল বেতন",salary],["Duty Start",profile.dutyStartTime],["OMS Work Off Deadline",cleaningExempt?"Attendance exempt":profile.workOffDeadline]]) +
        heading("দায়িত্ব গ্রহণ ও কর্মীর অঙ্গীকার") +
        [
          "আমি অর্পিত কাজ যথাসময়ে, সততা ও পেশাদারিত্বের সঙ্গে সম্পন্ন করব এবং কাজের অগ্রগতি ও সমস্যার বিষয়ে সংশ্লিষ্ট কর্তৃপক্ষকে অবহিত করব।",
          "আমি প্রতিষ্ঠানের বৈধ কর্মনীতি, উপস্থিতি, অনুমোদিত বিরতি, তথ্য-নিরাপত্তা ও অফিসের সম্পদ ব্যবহারের নিয়ম মেনে চলব।",
          "আমি নিজের নামে বরাদ্দ OMS অ্যাকাউন্ট ব্যবহার করব, অন্যকে পাসওয়ার্ড দেব না এবং কোনো ভুল, তথ্য ফাঁস বা নিরাপত্তা সমস্যা হলে দ্রুত জানাব।",
          "প্রদত্ত ব্যক্তিগত তথ্য যথাসম্ভব সঠিক; পরিবর্তন হলে HR-কে জানাব। নিয়োগপত্র ও চুক্তির একটি কপি গ্রহণ করব এবং অস্পষ্ট শর্ত সম্পর্কে ব্যাখ্যা চাইতে পারব।"
        ].map(paragraph).join("") + duties +
        paragraph("অনুগ্রহ করে আমার যোগদান গ্রহণ করে প্রয়োজনীয় দায়িত্ব, প্রশিক্ষণ ও অনুমোদিত কর্ম-অ্যাক্সেস প্রদান করবেন।"),
    },
    {
      title: "দীর্ঘমেয়াদি নিয়োগপত্র",
      subtitle: begin + " থেকে কার্যকর",
      bodyHtml: paragraph("প্রিয় " + profile.user.name + ",") +
        subject("বিষয়: " + profile.designation + " পদে নিয়োগ ও চাকরির শর্তাবলি।") +
        paragraph(profile.probationRequired
          ? `Trendy Deals BD-এ আপনার ১৫ দিনের প্রাথমিক মূল্যায়ন সন্তোষজনক হওয়ায় আপনাকে ${profile.designation} পদে দীর্ঘমেয়াদি ভিত্তিতে নিয়োগ প্রদান করা হলো। যোগদানের কার্যকর তারিখ ${join}।`
          : `Trendy Deals BD-এ আপনাকে ${profile.designation} পদে সরাসরি দীর্ঘমেয়াদি ভিত্তিতে নিয়োগ প্রদান করা হলো। যোগদানের কার্যকর তারিখ ${join}।`) +
        termsTable([["নিয়োগকারী প্রতিষ্ঠান","Trendy Deals BD"],["পদ ও বিভাগ",profile.designation],["যোগদান",join],["চুক্তির নির্ধারিত মেয়াদ",begin+" – "+finish],["মাসিক মূল বেতন",salary],["Duty Start / Work Off",cleaningExempt?profile.dutyStartTime+" / Attendance exempt":profile.dutyStartTime+" / "+profile.workOffDeadline],["সান্ধ্য বিরতি",String(profile.eveningBreakMinutes)+" মিনিট; প্রযোজ্য অন্যান্য বিরতি বহাল"]]) +
        numberedTerms([
          ["পদ, রিপোর্টিং ও কাজের পরিধি","কর্মী নির্ধারিত পদে কাজ করবেন এবং মনোনীত তত্ত্বাবধায়কের নির্দেশনা অনুসরণ করবেন। নিজ দায়িত্বের সঙ্গে সম্পর্কিত যুক্তিসঙ্গত ও বৈধ কাজে সহযোগিতা করবেন। পদের মৌলিক পরিবর্তন লিখিতভাবে জানানো হবে।"],
          ["বেতন, সুবিধা ও পরিশোধ",`নির্ধারিত মাসিক মূল বেতন ${salary}। প্রযোজ্য ভাতা, অতিরিক্ত কাজের পারিশ্রমিক ও অন্যান্য আইনগত পাওনা বহাল থাকবে। ${payroll}`],
          ["কর্মঘণ্টা ও উপস্থিতি",cleaningExempt ? workHours : workHours+" কর্মী নিজে হাজিরা ও Work Off রেকর্ড করবেন; রেকর্ডে ভুল হলে যথাযথ প্রমাণসহ সংশোধনের আবেদন করতে পারবেন।"],
          ["ছুটি ও অনুপস্থিতি",leave],
          ["কাজের মান ও পেশাগত আচরণ","গ্রাহক, সহকর্মী ও ব্যবসায়িক অংশীদারদের প্রতি সম্মানজনক আচরণ করতে হবে। কাজের নির্ভুলতা, সময়সীমা, নিরাপত্তা ও মান বজায় রাখতে হবে। সমস্যা হলে দ্রুত রিপোর্ট করতে হবে।"],
          ["গোপনীয়তা ও অফিস সম্পদ","গ্রাহকের তথ্য, পণ্যের সোর্স, মূল্য, কনটেন্ট, সফটওয়্যার ও ব্যবসায়িক রেকর্ড কেবল অনুমোদিত কাজে ব্যবহার করা যাবে। ডিভাইস, নথি ও লগইন নিরাপদ রাখতে হবে।"],
          ["দক্ষতাভিত্তিক বেতন বৃদ্ধি ও পর্যালোচনা",incrementPolicy],
          ["পদত্যাগ ও নোটিশ",resignationPolicy+" চাকরি সমাপ্তি ও চূড়ান্ত পাওনা প্রযোজ্য আইন অনুযায়ী নিষ্পত্তি হবে।"]
        ]) + duties + heading("গ্রহণ ও সম্মতি") +
        paragraph("কর্মী নিয়োগের শর্তাবলি পড়ে ও বুঝে গ্রহণ করবেন। আইনগত অধিকার অক্ষুণ্ণ থাকবে। উভয় পক্ষ স্বাক্ষর করে একটি করে কপি সংরক্ষণ করবেন।"),
    },
    {
      title: "৬ মাসের কর্মসংস্থান ও গোপনীয়তা চুক্তিপত্র",
      subtitle: begin + " – " + finish,
      witness: true,
      bodyHtml: paragraph(`এই চুক্তি Trendy Deals BD, প্রোপ্রাইটর আবদুল্লাহ আল আজাদ (প্রথম পক্ষ বা প্রতিষ্ঠান) এবং ${profile.user.name}, ${profile.designation} (দ্বিতীয় পক্ষ বা কর্মী)-এর মধ্যে সম্পাদিত হলো। উভয় পক্ষ নিম্নোক্ত শর্তাবলি বুঝে সম্মত হচ্ছেন; প্রযোজ্য আইন ও বিধি সর্বদা অগ্রাধিকার পাবে।`) +
        numberedTerms([
          ["চুক্তির উদ্দেশ্য ও মেয়াদ",`চুক্তির নির্ধারিত কার্যকাল ${begin} থেকে ${finish} পর্যন্ত ৬ মাস। এ সময় উভয় পক্ষ সৎ বিশ্বাসে কর্মসম্পর্ক বজায় রাখবে। মেয়াদ শেষ হলে পরবর্তী কর্মসম্পর্ক বা নবায়ন লিখিতভাবে নির্ধারিত হবে; আইনগত চাকরির মর্যাদা, ধারাবাহিকতা ও অধিকার অক্ষুণ্ণ থাকবে।`],
          ["পদ ও দায়িত্ব",`কর্মীর নির্ধারিত পদ ${profile.designation}। নিয়োগপত্রের পদভিত্তিক দায়িত্ব এই চুক্তির সঙ্গে প্রযোজ্য হবে। কর্মী অনুমোদিত সীমার মধ্যে কাজ করবেন এবং সমস্যা বা অমিল তত্ত্বাবধায়ককে জানাবেন।`],
          ["কর্মস্থল, রোস্টার ও কর্মঘণ্টা",workHours+` নির্ধারিত সান্ধ্য বিরতি ${profile.eveningBreakMinutes} মিনিট; আইন অনুযায়ী অন্যান্য বিরতি, বিশ্রাম ও সাপ্তাহিক ছুটি বহাল থাকবে। অনুমোদিত অতিরিক্ত কাজের জন্য প্রযোজ্য পারিশ্রমিক দিতে হবে।`],
          ["হাজিরা ও কাজের রেকর্ড",cleaningExempt ? exemptPolicy : "OMS-এ কর্মীর নিজস্ব উপস্থিতি, Work Off এবং প্রযোজ্য বিরতির রেকর্ড সংরক্ষিত হবে। ভুল রেকর্ড বা প্রযুক্তিগত সমস্যার ক্ষেত্রে কর্তৃপক্ষ যাচাই করে সংশোধনের ব্যবস্থা করবে। অন্যের নামে হাজিরা বা অননুমোদিত পরিবর্তন করা যাবে না।"],
          ["মূল বেতন ও বেতন হিসাব",`মাসিক মূল বেতন ${salary}। ${payroll} কর্মী বেতন ও সমন্বয়ের বিবরণ দেখতে এবং ভুল থাকলে সংশোধনের আবেদন করতে পারবেন।`],
          ["ছুটি, অসুস্থতা ও অনুপস্থিতি",leave+" অনুমোদন না পাওয়া আবেদন ও অননুমোদিত অনুপস্থিতি আলাদাভাবে নথিভুক্ত হবে। আইনগত ছুটি ও সুবিধা কোনো অভ্যন্তরীণ অনুমোদন ব্যবস্থার কারণে বাতিল হবে না।"],
          ["অগ্রিম, ঋণ ও অন্যান্য পাওনা","কর্মীর অনুরোধে অনুমোদিত অগ্রিম বেতন বা ঋণ আলাদা হিসাবভুক্ত হবে। কর্মীর হয়ে প্রতিষ্ঠান কোনো অর্থ পরিশোধ করলে তা কোন ধরনের পাওনা বা ঋণ, তার লিখিত প্রমাণ রাখা হবে। বেতন থেকে সমন্বয় আইনসম্মত সীমা ও অনুমোদন অনুযায়ী হবে; একই টাকা দুবার কাটা যাবে না।"],
          ["গোপনীয় তথ্যের সংজ্ঞা","গ্রাহকের তথ্য, অর্ডার, ফোন, ঠিকানা, পেমেন্ট, পণ্যের সোর্স, সরবরাহকারী, ক্রয়মূল্য, স্টক, বিজ্ঞাপন, কনটেন্ট, সফটওয়্যার, রিপোর্ট, পাসওয়ার্ড এবং অপ্রকাশিত ব্যবসায়িক পরিকল্পনা এই ধারার আওতায় পড়বে। সর্বজনবিদিত বা আইনসম্মতভাবে প্রাপ্ত স্বাধীন তথ্য এতে অন্তর্ভুক্ত নয়।"],
          ["গোপনীয় তথ্যের ব্যবহার ও সুরক্ষা","গোপনীয় তথ্য অনুমোদিত অফিসিয়াল কাজ ছাড়া ব্যবহার, অননুমোদিত কপি, প্রকাশ, বিক্রি বা ব্যক্তিগত অ্যাকাউন্টে স্থানান্তর করা যাবে না। তথ্য ফাঁস বা সন্দেহজনক প্রবেশের ঘটনা দ্রুত জানাতে হবে। তথ্য আইনসঙ্গতভাবে গোপন থাকা পর্যন্ত চাকরি শেষের পরও এই দায়িত্ব বহাল থাকবে।"],
          ["বৈধ প্রকাশ ও অভিযোগের অধিকার","প্রযোজ্য আইন, আদালত বা ক্ষমতাপ্রাপ্ত কর্তৃপক্ষের কাছে প্রয়োজনীয় তথ্য প্রকাশ, শ্রম অধিকার প্রয়োগ, আইনগত পরামর্শ গ্রহণ বা বৈধ অভিযোগ দায়ের এই গোপনীয়তা শর্তে নিষিদ্ধ নয়।"],
          ["ডিজিটাল অ্যাকাউন্ট ও তথ্য-নিরাপত্তা","নিজস্ব অনুমোদিত অ্যাকাউন্ট ব্যবহার, পাসওয়ার্ড সুরক্ষা, প্রয়োজনীয় অ্যাক্সেস সীমা মেনে চলা এবং অনুমতি ছাড়া সফটওয়্যার বা ডেটা রপ্তানি না করা কর্মীর দায়িত্ব। প্রতিষ্ঠানও কর্মীর ব্যক্তিগত তথ্য কেবল বৈধ ও প্রয়োজনীয় উদ্দেশ্যে সুরক্ষিতভাবে ব্যবহার করবে।"],
          ["কাজের ফলাফল ও মেধাস্বত্ব","চাকরির নির্ধারিত দায়িত্বের অংশ হিসেবে তৈরি ছবি, ভিডিও, গ্রাফিক্স, কপি, নথি ও ডিজিটাল ফাইলের ব্যবহার ও মালিকানা প্রযোজ্য মেধাস্বত্ব আইন এবং লিখিত চুক্তি অনুযায়ী প্রতিষ্ঠানের জন্য নির্ধারিত হবে। কর্মীর আগে থেকে থাকা নিজস্ব কাজ ও তৃতীয় পক্ষের লাইসেন্সের অধিকার অক্ষুণ্ণ থাকবে। অনুমোদন ছাড়া কপিরাইট লঙ্ঘনকারী উপাদান ব্যবহার করা যাবে না।"],
          ["অফিস সম্পদ ও হস্তান্তর","প্রদত্ত ডিভাইস, যন্ত্রপাতি, নথি, অ্যাকাউন্ট এবং অন্যান্য সম্পদ যত্নসহকারে ব্যবহার করতে হবে। চাকরি শেষ বা দায়িত্ব পরিবর্তনের সময় তালিকা অনুযায়ী হস্তান্তর করতে হবে। স্বাভাবিক ক্ষয় বা প্রমাণহীন ক্ষতির জন্য স্বয়ংক্রিয় কর্তন করা হবে না।"],
          ["পেশাগত আচরণ ও স্বার্থের সংঘাত","সহকর্মী ও গ্রাহকের প্রতি সম্মান, নিরাপদ কর্মপরিবেশ এবং বৈষম্য ও হয়রানিমুক্ত আচরণ বজায় রাখতে হবে। কাজের সঙ্গে সরাসরি স্বার্থের সংঘাত সৃষ্টি হলে কর্তৃপক্ষকে জানাতে হবে; আইনসম্মত ব্যক্তিগত কর্মকাণ্ডে অযৌক্তিক বাধা আরোপ করা হবে না।"],
          ["কাজের মান, প্রশিক্ষণ ও পর্যালোচনা","প্রতিষ্ঠান কাজের নির্দেশনা, প্রয়োজনীয় প্রশিক্ষণ ও যুক্তিসঙ্গত সহায়তা প্রদান করবে। কর্মীর কাজের মান ও অগ্রগতি পর্যালোচনায় সুনির্দিষ্ট প্রতিক্রিয়া দেওয়া হবে। পদের পরিবর্তন লিখিতভাবে এবং আইনসম্মতভাবে কার্যকর হবে।"],
          ["দক্ষতাভিত্তিক বেতন বৃদ্ধি",incrementPolicy],
          ["শৃঙ্খলা, অভিযোগ ও ন্যায়সংগত প্রক্রিয়া","অসদাচরণ, নীতি ভঙ্গ বা উপস্থিতির অনিয়মের অভিযোগে প্রযোজ্য নোটিশ, ব্যাখ্যা দেওয়ার সুযোগ এবং আইনসম্মত প্রক্রিয়া অনুসরণ করা হবে। কর্মী বেতন, নিরাপত্তা, হয়রানি বা কাজের শর্ত নিয়ে কর্তৃপক্ষ কিংবা আইনসম্মত সংস্থার কাছে অভিযোগ করতে পারবেন।"],
          ["পদত্যাগ ও ৬০ দিনের লিখিত নোটিশ",resignationPolicy],
          ["মেয়াদপূর্ব সমাপ্তি ও আইনসম্মত নিষ্পত্তি",`পদত্যাগ বা চাকরি সমাপ্তির ক্ষেত্রে প্রযোজ্য আইন অনুযায়ী নোটিশ ও পাওনা নিষ্পত্তি হবে। ৬ মাস পূর্ণ হওয়ার আগে চাকরি ছাড়ার কারণে স্বয়ংক্রিয় জরিমানা হবে না। পূর্বনির্ধারিত ${money(profile.earlyExitSettlementLimit)} সীমা কেবল আইনসম্মত, প্রকৃত, প্রমাণিত ও যথাযথ প্রক্রিয়ায় নির্ধারিত দাবির সর্বোচ্চ সীমা হিসেবে বিবেচ্য; এটি ঋণ বা অবধারিত কর্তন নয়।`],
          ["চূড়ান্ত পাওনা ও অ্যাক্সেস বন্ধ","চাকরি শেষ হলে অর্জিত বেতন, প্রাপ্য ভাতা, ছুটির পাওনা ও অন্যান্য আইনগত সুবিধা নির্ধারিত সময়ের মধ্যে নিষ্পত্তি করা হবে। বৈধ ঋণ বা অগ্রিম আলাদাভাবে সমন্বয় হবে। দায়িত্ব হস্তান্তর শেষে অফিসিয়াল অ্যাক্সেস প্রত্যাহার করা হবে।"],
          ["চুক্তি সংশোধন ও আইনের প্রাধান্য","এই চুক্তির পরিবর্তন লিখিতভাবে নথিভুক্ত হবে এবং প্রযোজ্য ক্ষেত্রে উভয় পক্ষ সম্মতি দেবেন। কোনো ধারা প্রযোজ্য আইন বা বাধ্যতামূলক অধিকারবিরোধী হলে সেই অংশ কার্যকর হবে না; অন্যান্য বৈধ ধারা বহাল থাকবে।"],
          ["সম্মতি ও স্বাক্ষর","উভয় পক্ষ চুক্তি পড়েছেন, বুঝেছেন, প্রয়োজনে ব্যাখ্যা নেওয়ার সুযোগ পেয়েছেন এবং আইনগত অধিকার অক্ষুণ্ণ রেখে স্বেচ্ছায় স্বাক্ষর করবেন। কর্মী ও প্রতিষ্ঠান একটি করে স্বাক্ষরিত কপি সংরক্ষণ করবেন।"]
        ]) + duties,
    },
  ];
  return blocks;
}

export async function createPermanentPacket(profile: EmploymentPdfProfile, images: SignatureImages = {}) {
  return renderPdf(await buildHtml(profile, buildPermanentDocumentBlocks(profile), images));
}

export async function createTerminationLetter(profile: EmploymentPdfProfile) {
  const terminationDate = profile.terminationDate || new Date();
  const blocks: DocumentBlock[] = [
    {
      title: "চাকরি সমাপ্তির পত্র",
      subtitle: formatBangladeshDate(terminationDate),
      bodyHtml: [
        `এই মর্মে জানানো যাচ্ছে যে, Trendy Deals BD-এ আপনার ${profile.designation} পদে কর্মসম্পর্ক ${formatBangladeshDate(terminationDate)} তারিখ থেকে সমাপ্ত করা হয়েছে/হবে।`,
        `কারণ: ${profile.terminationReason || "প্রশাসনিক সিদ্ধান্ত"}`,
        "চাকরি সমাপ্তির সঙ্গে সঙ্গে OMS ও অন্যান্য অফিসিয়াল অ্যাক্সেস নিষ্ক্রিয় করা হবে। কোম্পানির ডিভাইস, নথি, আইডি, পাসওয়ার্ড/অ্যাক্সেস, গ্রাহক তথ্য ও অন্যান্য সম্পদ হস্তান্তর করতে হবে।",
        "চাকরি শেষ হলেও গ্রাহক, পণ্য, সোর্সিং, ব্যবসায়িক তথ্য ও অন্যান্য গোপনীয় তথ্য সম্পর্কিত গোপনীয়তার বাধ্যবাধকতা বহাল থাকবে। বকেয়া পাওনা বা সমন্বয় প্রযোজ্য আইন ও রেকর্ড অনুযায়ী নিষ্পত্তি করা হবে।",
      ]
        .map(paragraph)
        .join(""),
    },
  ];

  return renderPdf(await buildHtml(profile, blocks));
}
