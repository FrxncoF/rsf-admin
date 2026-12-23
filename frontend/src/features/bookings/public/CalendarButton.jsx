/** "Agregar a Google Calendar": botón chico y secundario; abre el evento prellenado (el enlace lo arma el servidor). */
export function CalendarButton({ href }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="mx-auto flex w-fit items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
    >
      <img src="/icons/google-calendar.png" alt="" className="size-4" /> Agregar a Google Calendar
    </a>
  );
}
