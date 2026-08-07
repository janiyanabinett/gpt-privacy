import { scoreBand } from '../analysis/score';
import type { AnalysisReport } from '../analysis/types';

const SEVERITY_LABEL: Record<string, string> = {
  good: 'at target',
  warn: 'close',
  bad: 'needs work',
  unknown: 'not measured',
};

export function MetricsPanel({ report }: { report: AnalysisReport }) {
  return (
    <section className="panel">
      <div className="score">
        <div className={`score-band band-${bandClass(report.score)}`}>
          {scoreBand(report.score)}
        </div>
        {report.score !== null && <div className="score-number">{report.score}<span>/100</span></div>}
      </div>

      <p className="caveat">
        These thresholds are a design prior taken from published stylist guidance, not a curve
        fitted to measured hairlines. Read the band, not the digits, and treat a borderline
        result as inconclusive.
      </p>

      {report.notes.length > 0 && (
        <ul className="notes">
          {report.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}

      <table className="metrics">
        <tbody>
          {report.metrics.map((metric) => (
            <tr key={metric.id} className={`sev-${metric.severity}`}>
              <th>{metric.label}</th>
              <td>{metric.display ?? '—'}</td>
              <td className="sev">{SEVERITY_LABEL[metric.severity]}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>What to do</h2>
      <ol className="advice">
        {report.advice.map((item) => (
          <li key={item.metricId} className={`sev-${item.severity}`}>
            {item.text}
          </li>
        ))}
      </ol>
    </section>
  );
}

function bandClass(score: number | null): string {
  if (score === null) return 'unknown';
  if (score >= 80) return 'good';
  if (score >= 55) return 'warn';
  return 'bad';
}
