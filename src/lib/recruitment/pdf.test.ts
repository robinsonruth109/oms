import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPermanentDocumentBlocks, createProbationPacket, type EmploymentPdfProfile } from "./pdf";

const profile: EmploymentPdfProfile = {
  user: { name: "Test Employee", username: "test-employee", role: "CONTENT_EDITOR" },
  fatherName: "Test", address: "Test address", phone: "01000000000", nidNumber: "0000000000",
  designation: "Content Editor", baseSalary: 15000, probationRequired: false, probationCompensation: 0,
  probationStartDate: new Date("2026-12-11T18:00:00Z"), probationEndDate: new Date("2026-12-11T18:00:00Z"),
  dutyStartTime: "09:00", workOffDeadline: "22:00", eveningBreakMinutes: 30,
  permanentJoinDate: new Date("2026-12-11T18:00:00Z"), agreementStartDate: new Date("2026-12-11T18:00:00Z"),
  agreementEndDate: new Date("2027-06-11T18:00:00Z"), earlyExitSettlementLimit: 10000,
  terminationDate: null, terminationReason: null,
};
test("direct recruitment excludes all probation language from the permanent packet", () => {
  const blocks = buildPermanentDocumentBlocks(profile);
  assert.equal(blocks.length, 3);
  const contents = blocks.map(b => [b.title, b.subtitle, b.bodyHtml].join(" ")).join("\n");
  assert.doesNotMatch(contents, /probation|preliminary|১৫\s*দিন|15\s*day|প্রাথমিক মূল্যায়ন|শিক্ষানবিশ|পরীক্ষাকাল|প্রবেশন/i);
  assert.match(contents, /সরাসরি দীর্ঘমেয়াদি ভিত্তিতে নিয়োগ/);
  assert.match(contents, /Content Editor/);
  assert.match(contents, /৬ মাসের কর্মসংস্থান/);
  assert.match(contents, /12 Dec 2026/);
});
test("probation recruitment retains the completed evaluation statement", () => {
  const blocks = buildPermanentDocumentBlocks({ ...profile, probationRequired: true });
  assert.match(blocks[1].bodyHtml, /১৫ দিনের প্রাথমিক মূল্যায়ন সন্তোষজনক/);
});
test("direct recruitment cannot generate a probation packet", async () => {
  await assert.rejects(createProbationPacket(profile), /not applicable/);
});

test("expanded permanent packet contains payroll, leave, role duties and manual consent clauses", () => {
  const blocks = buildPermanentDocumentBlocks(profile);
  assert.match(blocks[0].bodyHtml, /দায়িত্ব গ্রহণ/);
  assert.match(blocks[1].bodyHtml, /বেতন, সুবিধা ও পরিশোধ/);
  assert.match(blocks[2].bodyHtml, /অগ্রিম, ঋণ ও অন্যান্য পাওনা/);
  assert.match(blocks[2].bodyHtml, /Non-paid Leave/);
  assert.match(blocks[2].bodyHtml, /সম্মতি ও স্বাক্ষর/);
  assert.match(blocks[2].bodyHtml, /Content Editor/);
});

test("appointment and agreement include merit increments and lawful resignation notice", () => {
  const blocks = buildPermanentDocumentBlocks(profile);
  for (const block of blocks.slice(1)) {
    assert.match(block.bodyHtml, /দক্ষতাভিত্তিক বেতন বৃদ্ধি/);
    assert.match(block.bodyHtml, /৬০ \(ষাট\) দিন/);
    assert.match(block.bodyHtml, /লিখিত পদত্যাগের নোটিশ/);
    assert.match(block.bodyHtml, /কম নোটিশকাল/);
    assert.match(block.bodyHtml, /নোটিশ মওকুফ/);
  }
});
