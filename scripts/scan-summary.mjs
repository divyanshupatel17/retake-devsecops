// Combines both image reports into one result.
import { readFileSync, writeFileSync } from 'node:fs';

const summary = { at: new Date().toISOString(), CRITICAL: 0, HIGH: 0, without_fix: 0, medium_or_lower: 0, packages_checked: {}, blocking: [] };
for (const image of ['app', 'edge']) {
  const { Results = [] } = JSON.parse(readFileSync(`reports/${image}.json`, 'utf8'));
  // An empty scan is a failure.
  summary.packages_checked[image] = Results.reduce((sum, result) => sum + (result.Packages?.length ?? 0), 0);
  if (!summary.packages_checked[image]) summary.blocking.push(`${image}: the scanner read no packages`);
  for (const finding of Results.flatMap((result) => result.Vulnerabilities ?? [])) {
    const serious = finding.Severity === 'CRITICAL' || finding.Severity === 'HIGH';
    if (!serious) summary.medium_or_lower++;
    else if (!finding.FixedVersion) summary.without_fix++;
    else { summary[finding.Severity]++; summary.blocking.push(`${image}: ${finding.VulnerabilityID} ${finding.PkgName} ${finding.InstalledVersion}, fixed in ${finding.FixedVersion}`); }
  }
}
writeFileSync('reports/summary.json', JSON.stringify(summary, null, 1));
for (const line of new Set(summary.blocking)) console.log(`BLOCKED ${line}`);
console.log(`Packages checked: ${JSON.stringify(summary.packages_checked)}`);
console.log(`Images: ${summary.CRITICAL} critical and ${summary.HIGH} high with a fix. Warnings: ${summary.without_fix} serious without a fix, ${summary.medium_or_lower} medium or lower.`);
process.exit(summary.blocking.length ? 1 : 0);
