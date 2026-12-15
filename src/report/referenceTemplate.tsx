import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { AssessmentResult, CounsellorRemarksSnapshot, StudentDetails } from "../domain.js";
import { intelligenceContent, riasecContent } from "./content.js";
import { referenceAssets } from "./referenceAssets.js";

export type ReferenceReportData = {
  student: StudentDetails;
  result: AssessmentResult;
  assessmentDate: string;
  counsellorRemarks?: CounsellorRemarksSnapshot;
  versionNumber?: number;
};

const css = `
@page{size:A4;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff;color:#111;font-family:Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}.sheet{position:relative;width:210mm;height:297mm;overflow:hidden;background:#fff;page-break-after:always;padding:10mm 15mm 9mm}.sheet:last-child{page-break-after:auto}.asset-sheet{padding:0}.asset-sheet img{display:block;width:210mm;height:297mm;object-fit:contain}.footer{position:absolute;bottom:5mm;right:10mm;font-size:7px;color:#555}.section{margin:3mm 0 2mm;background:#777;color:#fff;font-weight:700;text-align:center;padding:1.4mm 2mm;font-size:10px}.section.blue{background:#0874b9}.subsection{background:#e6e6e6;color:#111;font-weight:700;padding:1.2mm 2mm;font-size:9px;margin:2mm 0}.intro{font-size:7.5px;line-height:1.35;text-align:justify;margin:1.5mm 0 2mm}.cover-ref{display:block;width:92mm;height:121mm;object-fit:contain;object-position:left top;margin-left:0}.details{width:100%;border-collapse:collapse;font-size:7.5px}.details td{border-bottom:1px solid #bbb;padding:1.1mm 2mm}.details td:first-child{width:30mm;font-weight:700}.score-layout{display:grid;grid-template-columns:78mm 1fr;gap:6mm;align-items:start}.table{border-collapse:collapse;width:100%;font-size:7px}.table th{background:#777;color:#fff;padding:1.2mm;border:1px solid #555}.table td{padding:1.05mm;border:1px solid #999}.table tr:nth-child(even) td{background:#f3f3f3}.rank1 td{background:#b9ef8b!important}.chart{border:1px solid #aaa;padding:3mm}.barrow{display:grid;grid-template-columns:28mm 1fr 11mm;gap:2mm;align-items:center;font-size:6.7px;margin:1.3mm 0}.track{height:4px;background:#eee}.fill{height:100%;background:#16a8d8}.legend{display:flex;gap:2mm;justify-content:center;margin-top:2mm;font-size:6px}.legend span{padding:1mm 2mm;color:#fff}.mi-grid{display:grid;grid-template-columns:1fr 1fr;gap:2.5mm}.mi-card{border:1px solid #888;display:grid;grid-template-columns:24mm 1fr;min-height:48mm;break-inside:avoid}.mi-name{background:#777;color:#fff;font-size:8px;font-weight:bold;padding:3mm 2mm;display:flex;align-items:center}.mi-copy{padding:2.2mm}.mi-copy p{font-size:6.5px;line-height:1.3;margin:0 0 1.2mm}.domain-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:4mm}.domain{border:1px solid #aaa;padding:3mm;text-align:center;min-height:55mm}.domain img{height:24mm;max-width:35mm;object-fit:contain}.domain h3{font-size:10px;margin:2mm 0}.domain strong{font-size:18px;color:#0874b9}.domain p{font-size:7px;line-height:1.35;text-align:left}.riasec-grid{display:grid;grid-template-columns:1fr 1fr;gap:3mm}.riasec{border:1px solid #999;padding:3mm;min-height:54mm}.riasec-head{display:flex;align-items:center;justify-content:space-between}.riasec-letter{width:10mm;height:10mm;border-radius:50%;background:#0874b9;color:#fff;display:grid;place-items:center;font-weight:bold}.riasec h3{font-size:10px;margin:1mm 0}.riasec p{font-size:7px;line-height:1.35}.badge{display:inline-block;background:#e8e8e8;padding:1mm 2mm;font-size:6.5px}.career-table td:nth-child(3),.career-table th:nth-child(3){text-align:right}.top td{background:#b9ef8b!important;font-weight:bold}.note{font-size:7px;background:#eee;border-left:3px solid #0874b9;padding:2mm 3mm;margin-top:3mm}

.sheet{--blue:#0874b9;--navy:#12324a;--gold:#f4b41a;background:linear-gradient(145deg,#fff 0%,#fff 72%,#f2f8fc 100%);padding:10mm 14mm}.sheet:before{content:"";position:absolute;left:0;top:0;width:3mm;height:100%;background:linear-gradient(#0874b9,#16a8d8 58%,#f4b41a)}.asset-sheet:before{display:none}.asset-sheet img{object-fit:cover}.footer{color:#70808d}.footer:before{content:"DISHA360  •  DISCOVER. DECIDE. DIRECT.  •  PERSONAL PSYCHOMETRIC REPORT";position:fixed;left:14mm;letter-spacing:.8px;color:#80909c}.section{background:linear-gradient(90deg,var(--navy),var(--blue));text-align:left;padding:2mm 4mm;border-radius:1.8mm;box-shadow:0 1.5mm 4mm #12324a20}.section.blue{background:linear-gradient(90deg,#0874b9,#16a8d8)}.intro{font-size:7.7px;line-height:1.45;color:#465866}.cover-hero{height:70mm;display:grid;grid-template-columns:58mm 1fr;gap:7mm;align-items:center;background:linear-gradient(135deg,#102f46,#0874b9);border-radius:4mm;padding:5mm 7mm;color:#fff;overflow:hidden;position:relative}.cover-hero:after{content:"";position:absolute;width:70mm;height:70mm;border:12mm solid #ffffff12;border-radius:50%;right:-30mm;top:-35mm}.cover-hero .cover-ref{width:53mm;height:60mm;object-fit:cover;border-radius:2.5mm;box-shadow:0 3mm 8mm #0005}.cover-copy{position:relative;z-index:1}.cover-copy small{font-size:7px;text-transform:uppercase;letter-spacing:1.4px;color:#bdeaff}.cover-copy h1{font-size:21px;line-height:1.05;margin:3mm 0 4mm}.cover-copy strong{display:inline-block;background:var(--gold);color:#17212b;padding:2mm 3mm;border-radius:1.5mm;font-size:10px}.details{border:1px solid #d7e2e9}.details td{background:#fff;border-color:#e1e9ee}.details td:first-child,.details td:nth-child(3){font-weight:700;color:#0874b9;background:#f2f8fc}.table{border-color:#cad8e1}.table th{background:#12324a}.chart,.mi-card,.domain,.riasec{border-color:#d2dee6;border-radius:2.5mm;background:#fff;box-shadow:0 1mm 3mm #12324a12}.track{border-radius:3mm;overflow:hidden}.fill{background:linear-gradient(90deg,#0874b9,#16a8d8);border-radius:3mm}.mi-card{overflow:hidden}.mi-name{background:linear-gradient(160deg,#12324a,#0874b9)}.domain{border-top:1.5mm solid var(--blue)}.domain:nth-child(2){border-top-color:#f4b41a}.domain:nth-child(3){border-top-color:#42a85a}.riasec-grid{gap:2.5mm}.riasec{min-height:43mm;padding:2.7mm}.riasec p{font-size:6.6px;line-height:1.3;margin:1mm 0;color:#465866}.riasec-letter{width:9mm;height:9mm;background:linear-gradient(135deg,#0874b9,#16a8d8)}.badge{border-radius:3mm;background:#eaf3f8;color:#16577e}.note{background:#eaf5fb;border-radius:0 2mm 2mm 0}
`;

function Sheet({ n, children, className = "" }: { n: number; children: React.ReactNode; className?: string }) {
  return <section className={`sheet ${className}`}>{children}{!className.includes("asset-sheet") && <div className="footer">{n}</div>}</section>;
}
function Section({ children, blue = false }: { children: React.ReactNode; blue?: boolean }) { return <div className={`section ${blue ? "blue" : ""}`}>{children}</div>; }
function RiasecBars({ result }: { result: AssessmentResult }) { return <div className="chart">{result.riasec.map(x => <div className="barrow" key={x.key}><span>{x.label}</span><div className="track"><div className="fill" style={{width:`${x.score*10}%`}}/></div><b>{x.score.toFixed(1)}</b></div>)}</div>; }
function Bars({ result }: { result: AssessmentResult }) { return <div className="chart">{result.multipleIntelligences.map(x => <div className="barrow" key={x.key}><span>{x.label}</span><div className="track"><div className="fill" style={{ width: `${x.percent / 16 * 100}%` }}/></div><b>{x.percent.toFixed(1)}%</b></div>)}<div className="legend"><span style={{background:"#e9002d"}}>Need attention</span><span style={{background:"#ffb000"}}>Less dominant</span><span style={{background:"#16a8d8"}}>Dominant</span><span style={{background:"#52b53d"}}>High dominant</span></div></div>; }

export function ReferenceReport({ data }: { data: ReferenceReportData }) {
  const { student, result } = data;
  const careers = result.careerRecommendations;

  return <>
    <Sheet n={1}>
      <div className="cover-hero"><img className="cover-ref" src={referenceAssets.cover} alt="Psychometric test report cover"/><div className="cover-copy"><small>Disha360 personal insight report · v{data.versionNumber || 1}</small><h1>Psychometric Assessment Report</h1><strong>{student.fullName}</strong></div></div>
      <Section>Personal Details</Section>
      <table className="details"><tbody>
        <tr><td>Name</td><td>{student.fullName}</td><td>Date of assessment</td><td>{new Date(data.assessmentDate).toLocaleDateString("en-IN")}</td></tr>
        <tr><td>Date of birth</td><td>{student.dateOfBirth}</td><td>Class / level</td><td>{student.educationLevel}</td></tr>
        <tr><td>Profession</td><td>{student.profession}</td><td>Gender</td><td>{student.gender}</td></tr>
        <tr><td>Email</td><td>{student.email}</td><td>Contact</td><td>{student.contactNumber}</td></tr>
        <tr><td>Institution</td><td>{student.institution || "—"}</td><td>Location</td><td>{student.city}, {student.country}</td></tr>
      </tbody></table>
      <Section>Multiple Intelligence Theory</Section>
      <p className="intro">There are eight vital kinds of intelligences by which one person differs from another. Multiple Intelligence theory explains that a strong aptitude in one intelligence does not necessarily imply the same aptitude in another. The profile below shows the relative distribution of the student’s eight intelligences.</p>
      <div className="score-layout"><table className="table"><thead><tr><th>Intelligence type</th><th>Score</th><th>Percent</th><th>Rank</th></tr></thead><tbody>{result.multipleIntelligences.map(x => <tr key={x.key} className={x.rank === 1 ? "rank1" : ""}><td>{x.label}</td><td>{x.raw}</td><td>{x.percent.toFixed(2)}%</td><td>{x.rank}</td></tr>)}</tbody></table><Bars result={result}/></div>
    </Sheet>

    <Sheet n={2}><Section>Gardner’s Multiple Intelligences</Section><div className="mi-grid">{result.multipleIntelligences.map(x => <div className="mi-card" key={x.key}><div className="mi-name">{x.label}</div><div className="mi-copy"><p><b>Intelligence description:</b> {intelligenceContent[x.key].description}</p><p><b>Preferred learning style:</b> {intelligenceContent[x.key].learning}</p><p><b>Typical roles and potential:</b> {intelligenceContent[x.key].roles}</p><p><b>Your result:</b> {x.raw}/40 · {x.percent.toFixed(2)}% · Rank {x.rank}</p></div></div>)}</div></Sheet>

    <Sheet n={3}><Section>Mackenzie’s Theory</Section><p className="intro">Mackenzie’s model groups the eight intelligences into three broad domains: Analytical, Interactive and Introspective.</p><div className="domain-grid">{result.mackenzieDomains.map(d => <div className="domain" key={d.key}><img src={referenceAssets.domains[d.key as keyof typeof referenceAssets.domains]} alt=""/><h3>{d.label}</h3><strong>{d.score.toFixed(2)}%</strong><p>{d.key === "analytical" ? "Logical, musical and naturalist intelligences promote analysing and incorporating data while accumulating knowledge." : d.key === "interactive" ? "Verbal, interpersonal and kinesthetic intelligences support expression and exploration of the environment." : "Intrapersonal and visual intelligences support learning through personal experiences and beliefs."}</p></div>)}</div><Section>R.I.A.S.E.C Theory</Section><div style={{display:"grid",gridTemplateColumns:"42mm 1fr",gap:"5mm",alignItems:"center"}}><img src={referenceAssets.riasec} style={{width:"40mm"}} alt="RIASEC model"/><p className="intro">Holland Codes represent six personality and work-environment types: Realistic, Investigative, Artistic, Social, Enterprising and Conventional. Recognising the main interest patterns can help a student understand aspirations and explore suitable environments.</p></div><table className="table" style={{marginTop:"4mm"}}><thead><tr><th>Code</th><th>Interest type</th><th>Score / 10</th><th>Classification</th></tr></thead><tbody>{result.riasec.map(r => <tr key={r.key}><td>{r.label[0]}</td><td>{r.label}</td><td>{r.score.toFixed(2)}</td><td>{r.classification}</td></tr>)}</tbody></table></Sheet>

    <Sheet n={4}><Section>R.I.A.S.E.C Theory — Personalities and Work Environments</Section><p className="intro">Your six interest themes are presented together so the complete pattern can be compared at a glance. Look for combinations of strong themes rather than treating one result as a fixed label.</p><div className="riasec-grid">{result.riasec.map(r => <div className="riasec" key={r.key}><div className="riasec-head"><span className="riasec-letter">{r.label[0]}</span><b>{r.score.toFixed(2)} / 10</b></div><h3>{r.label}</h3><p>{riasecContent[r.key]}</p><p><b>Classification:</b> {r.classification}</p><span className="badge">Values · aptitudes · learning style · environment</span></div>)}</div><Section blue>RIASEC profile at a glance</Section><RiasecBars result={result}/><p className="note">Use the strongest themes as starting points for subject trials, projects, conversations with practitioners and qualified career guidance.</p></Sheet>

    <Sheet n={5}><Section>Career Suggestions Based on Multiple Intelligences</Section><p className="intro">Career compatibility values below reproduce the workbook’s verified weighted formulas. The three highest-scoring careers are highlighted.</p><table className="table career-table"><thead><tr><th>Rank</th><th>Career option</th><th>Field</th><th>Compatibility</th></tr></thead><tbody>{careers.map(c => <tr key={c.career} className={c.rank <= 3 ? "top" : ""}><td>{c.rank}</td><td>{c.career}</td><td>{c.category}</td><td>{c.score.toFixed(2)}%</td></tr>)}</tbody></table></Sheet>

    <Sheet n={6}><Section blue>Career Analysis Summary</Section><p className="intro">The recommendations combine verified intelligence sub-facets and weights from the original workbook. They should be explored alongside academic performance, interests, values and practical exposure.</p><div className="mi-grid">{Array.from(new Set(careers.map(c => c.category))).map(cat => <div className="mi-card" key={cat}><div className="mi-name">{cat}</div><div className="mi-copy">{careers.filter(c => c.category === cat).map(c => <p key={c.career}><b>#{c.rank} {c.career}</b> — {c.score.toFixed(2)}%</p>)}</div></div>)}</div><p className="note">This report supports reflection and informed discussion. It does not guarantee career success or replace professional counselling.</p></Sheet>

    {data.counsellorRemarks && (
      <Sheet n={7}>
        <Section blue>Certified Counsellor Remarks &amp; Action Plan</Section>
        <p className="intro">The following personalised guidance was recorded after your one-to-one Disha360 counselling session with <b>{data.counsellorRemarks.counsellorName}</b> on {new Date(data.counsellorRemarks.submittedAt).toLocaleDateString("en-IN")}.</p>
        <div className="mi-card" style={{gridTemplateColumns:"1fr",minHeight:"36mm",marginBottom:"4mm"}}>
          <div className="mi-copy" style={{padding:"4mm"}}>
            <p style={{fontSize:"9px",fontWeight:700,color:"#0874b9",marginBottom:"2mm"}}>SESSION SUMMARY</p>
            <p style={{fontSize:"8.5px",lineHeight:1.5}}>{data.counsellorRemarks.summary}</p>
          </div>
        </div>
        <div className="mi-card" style={{gridTemplateColumns:"1fr",minHeight:"48mm",marginBottom:"4mm"}}>
          <div className="mi-copy" style={{padding:"4mm"}}>
            <p style={{fontSize:"9px",fontWeight:700,color:"#0874b9",marginBottom:"2mm"}}>RECOMMENDED ACTION PLAN</p>
            <p style={{fontSize:"8.5px",lineHeight:1.55,whiteSpace:"pre-line"}}>{data.counsellorRemarks.actionPlan}</p>
          </div>
        </div>
        <div className="note" style={{padding:"4mm",fontSize:"8.5px"}}>
          <b>Counsellor Remarks:</b> {data.counsellorRemarks.remarks}
        </div>
      </Sheet>
    )}

    {referenceAssets.fullPages.map((src, i) => <Sheet n={i + (data.counsellorRemarks ? 8 : 7)} className="asset-sheet" key={i}><img src={src} alt={`Reference report page ${i + 8}`}/></Sheet>)}
  </>;
}

export function renderReferenceReport(data: ReferenceReportData) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Psychometric Test Report</title><style>${css}</style></head><body>${renderToStaticMarkup(<ReferenceReport data={data}/>)}</body></html>`;
}
