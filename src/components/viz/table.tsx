/** Every chart carries its figures as a table as well, one click away. */
export default function DataTable({ head, rows, note }: { head: string[]; rows: (string | number)[][]; note?: string }) {
  return (
    <details className="group mt-3">
      <summary className="caption inline-flex cursor-pointer list-none items-center gap-1.5 hover:text-fg">
        <svg width="9" height="9" viewBox="0 0 10 10" className="transition-transform group-open:rotate-90" aria-hidden>
          <path d="M3 1l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        View the data
      </summary>
      <div className="well mt-2 max-h-[220px] overflow-auto p-3">
        <table className="dtable !text-[12px]">
          <thead>
            <tr>
              {head.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j} className="!py-1.5">
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {note && <p className="caption mt-2">{note}</p>}
      </div>
    </details>
  );
}
