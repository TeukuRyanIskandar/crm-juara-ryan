/**
 * Builds the Google Apps Script lead-capture snippet a superadmin copies into
 * the Apps Script console, ported from legacy `buildAppsScript()`
 * (`public/index.html:2699`).
 *
 * The fields this template writes to `juara_leads` match the live integration
 * confirmed by ticket 01: `name`, `phone`, `negeri`, `pakej`, `pax`,
 * `tarikh`, `campaign`, plus generated `status` ("New"), `value` (0),
 * `createdAt`/`updatedAt`/`date`. The actual Firestore write is left as a
 * stub comment exactly as in the legacy template — whoever deployed the live
 * script completed that call by hand outside this repo, and the new app
 * preserves that contract (see ticket 01's caveat).
 */
export function buildAppsScript(
  projectId: string,
  packageAssignments: Record<string, readonly string[]>,
): string {
  const assignLines = Object.keys(packageAssignments)
    .map(
      (key) =>
        '    "' + key + '": [' +
        (packageAssignments[key] ?? [])
          .map((a) => '"' + a + '"')
          .join(', ') +
        ']',
    )
    .join(',\n')

  return (
    '// ==== Juara Travel — Lead Capture + Rotator (Apps Script) ====\n' +
    '// Auto-rotate agent ikut pakej.\n' +
    'var PROJECT_ID = "' + projectId + '";\n' +
    'var ASSIGN = {\n' +
    (assignLines || '    // (belum ada assignment)') +
    '\n};\n' +
    'function doPost(e){\n' +
    '  var d = JSON.parse(e.postData.contents);\n' +
    '  var lead = { name:d.name, phone:d.phone, negeri:d.negeri||"", pakej:d.pakej||"",\n' +
    '    pax:parseInt(d.pax)||1, tarikh:d.tarikh||"", campaign:d.campaign||"",\n' +
    '    status:"New", value:0, createdAt:new Date().toISOString(),\n' +
    '    updatedAt:new Date().toISOString(), date:new Date().toISOString().split("T")[0] };\n' +
    '  var url = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID +\n' +
    '    "/databases/(default)/documents/juara_leads";\n' +
    '  // ... hantar `lead` melalui UrlFetchApp dengan token servis anda\n' +
    '}'
  )
}
