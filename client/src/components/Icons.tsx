import { MARK } from '../lib/mark';
// One outline icon set, 1.5px stroke. The navigation icons come from Lucide (ISC, see THIRD_PARTY_NOTICES.md); the rest are our own.
const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

/** Lucide “compass” (ISC) */
export const IconValues = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...P}>
    <circle cx="12" cy="12" r="10" />
    <path d="m16.24 7.76-1.804 5.411a2 2 0 0 1-1.265 1.265L7.76 16.24l1.804-5.411a2 2 0 0 1 1.265-1.265z" />
  </svg>
);

/** Lucide “graduation-cap” (ISC) */
export const IconGrades = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...P}>
    <path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z" />
    <path d="M22 10v6" />
    <path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5" />
  </svg>
);
/** Lucide “chart-pie” (ISC) */
export const IconTimeReport = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...P}>
    <path d="M21 12c.552 0 1.005-.449.95-.998a10 10 0 0 0-8.953-8.951c-.55-.055-.998.398-.998.95v8a1 1 0 0 0 1 1z" />
    <path d="M21.21 15.89A10 10 0 1 1 8 2.83" />
  </svg>
);
/** Lucide “list-checks” (ISC) */
export const IconRoutines = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...P}>
    <path d="M13 5h8" />
    <path d="M13 12h8" />
    <path d="M13 19h8" />
    <path d="m3 17 2 2 4-4" />
    <path d="m3 7 2 2 4-4" />
  </svg>
);
/** Lucide “receipt-text” (ISC) */
export const IconBills = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...P}>
    <path d="M13 16H8" />
    <path d="M14 8H8" />
    <path d="M16 12H8" />
    <path d="M4 3a1 1 0 0 1 1-1 1.3 1.3 0 0 1 .7.2l.933.6a1.3 1.3 0 0 0 1.4 0l.934-.6a1.3 1.3 0 0 1 1.4 0l.933.6a1.3 1.3 0 0 0 1.4 0l.933-.6a1.3 1.3 0 0 1 1.4 0l.934.6a1.3 1.3 0 0 0 1.4 0l.933-.6A1.3 1.3 0 0 1 19 2a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1 1.3 1.3 0 0 1-.7-.2l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.934.6a1.3 1.3 0 0 1-1.4 0l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-1.4 0l-.934-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-.7.2 1 1 0 0 1-1-1z" />
  </svg>
);

/** The planner's mark ("Signed off"); geometry in lib/mark.ts. The tick has pathLength 1 so it can be drawn in. */
export const Mark = () => (
  <svg viewBox={MARK.viewBox} aria-hidden="true" className="mark-svg">
    <g fill="none" strokeWidth={MARK.stroke} strokeLinecap="round" strokeLinejoin="round">
      <path d={MARK.box} stroke="var(--text)" />
      <path className="mark-tick" d={MARK.tick} stroke="var(--hue)" pathLength={1} />
    </g>
  </svg>
);

/** Lucide “calendar-clock” (ISC) */
export const IconDay = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...P}>
    <path d="M16 2v3" />
    <path d="M17 15.5v1.7l1 .625" />
    <path d="M21 8.936V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3.935" />
    <path d="M3 9h9.873" />
    <path d="M8 2v3" />
    <circle cx="17" cy="17" r="5" />
  </svg>
);
/** Lucide “calendar-range” (ISC) */
export const IconWeek = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...P}>
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <path d="M16 2v3" />
    <path d="M3 9h18" />
    <path d="M8 2v3" />
    <path d="M17 13h-6" />
    <path d="M13 17H7" />
    <path d="M7 13h.01" />
    <path d="M17 17h.01" />
  </svg>
);
/** Lucide “goal” (ISC) */
export const IconQuarter = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...P}>
    <path d="M12 13V2l8 4-8 4" />
    <path d="M20.561 10.222a9 9 0 1 1-12.55-5.29" />
    <path d="M8.002 9.997a5 5 0 1 0 8.9 2.02" />
  </svg>
);
/** Lucide “chart-line” (ISC) */
export const IconMetrics = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...P}>
    <path d="M3 3v16a2 2 0 0 0 2 2h16" />
    <path d="m19 9-5 5-4-4-3 3" />
  </svg>
);
/** Lucide “power” (ISC) */
export const IconShutdown = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...P}>
    <path d="M12 2v10" />
    <path d="M18.4 6.6a9 9 0 1 1-12.77.04" />
  </svg>
);
/** Lucide “keyboard” (ISC) */
export const IconKeyboard = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...P}>
    <path d="M10 8h.01" />
    <path d="M12 12h.01" />
    <path d="M14 8h.01" />
    <path d="M16 12h.01" />
    <path d="M18 8h.01" />
    <path d="M6 8h.01" />
    <path d="M7 16h10" />
    <path d="M8 12h.01" />
    <rect width="20" height="16" x="2" y="4" rx="2" />
  </svg>
);
/** Lucide “sliders-horizontal” (ISC) */
export const IconSettings = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...P}>
    <path d="M10 5H3" />
    <path d="M12 19H3" />
    <path d="M14 3v4" />
    <path d="M16 17v4" />
    <path d="M21 12h-9" />
    <path d="M21 19h-5" />
    <path d="M21 5h-7" />
    <path d="M8 10v4" />
    <path d="M8 12H3" />
  </svg>
);
export const IconLeft = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M12 5l-5 5 5 5" /></svg>
);
export const IconRight = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M8 5l5 5-5 5" /></svg>
);
export const IconCheck = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M4.5 10.5l3.5 3.5 7.5-8" /></svg>
);
export const IconPlus = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M10 4v12M4 10h12" /></svg>
);
export const IconCalendar = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}>
    <rect x="3" y="4.5" width="14" height="12.5" rx="1.5" /><path d="M3 8.5h14M7 3v3M13 3v3M6.5 11.5h2M11.5 11.5h2M6.5 14h2" />
  </svg>
);
export const IconEye = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}>
    <path d="M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10z" /><circle cx="10" cy="10" r="2.5" />
  </svg>
);
export const IconEyeOff = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}>
    <path d="M8.2 4.7A8 8 0 0 1 10 4.5c5 0 8 5.5 8 5.5a14 14 0 0 1-2.2 2.9M5.6 6A13.6 13.6 0 0 0 2 10s3 5.5 8 5.5a7.7 7.7 0 0 0 3.8-1" />
    <path d="M8.3 8.3a2.5 2.5 0 0 0 3.4 3.4M3 3l14 14" />
  </svg>
);
export const IconX = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M5.5 5.5l9 9M14.5 5.5l-9 9" /></svg>
);
export const IconRevise = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M4 6h9M4 10h5M12 10l4 4M16 10l-4 4" /></svg>
);
/** Lucide “calendar-days” (ISC) */
export const IconMonth = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...P}>
    <path d="M8 2v3" />
    <path d="M16 2v3" />
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <path d="M3 9h18" />
    <path d="M8 13h.01" />
    <path d="M12 13h.01" />
    <path d="M16 13h.01" />
    <path d="M8 17h.01" />
    <path d="M12 17h.01" />
    <path d="M16 17h.01" />
  </svg>
);
/** Lucide “timer” (ISC) */
export const IconFocus = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...P}>
    <line x1="10" x2="14" y1="2" y2="2" />
    <line x1="12" x2="15" y1="14" y2="11" />
    <circle cx="12" cy="14" r="8" />
  </svg>
);
/** Lucide “repeat” (ISC) */
export const IconHabits = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...P}>
    <path d="m17 2 4 4-4 4" />
    <path d="M3 11v-1a4 4 0 0 1 4-4h14" />
    <path d="m7 22-4-4 4-4" />
    <path d="M21 13v1a4 4 0 0 1-4 4H3" />
  </svg>
);
export const IconMore = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true">
    <g fill="currentColor"><circle cx="4.5" cy="10" r="1.6" /><circle cx="10" cy="10" r="1.6" /><circle cx="15.5" cy="10" r="1.6" /></g>
  </svg>
);
export const IconPrint = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}>
    <path d="M6 7V3h8v4M6 14H4.5A1.5 1.5 0 0 1 3 12.5v-4A1.5 1.5 0 0 1 4.5 7h11A1.5 1.5 0 0 1 17 8.5v4a1.5 1.5 0 0 1-1.5 1.5H14" />
    <rect x="6" y="11" width="8" height="6" rx="1" />
  </svg>
);
export const IconCheck = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M4.5 10.5l3.6 3.6 7.4-8" /></svg>
);
/** Nine dots: a row put in another place by hand. */
export const IconGripDots = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true"><g fill="currentColor">{[5, 10, 15].flatMap((y) => [5, 10, 15].map((x) => <circle key={`${x} ${y}`} cx={x} cy={y} r="1.35" />))}</g></svg>
);
export const IconGrip = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true"><g fill="currentColor"><circle cx="7.5" cy="5" r="1.3" /><circle cx="12.5" cy="5" r="1.3" /><circle cx="7.5" cy="10" r="1.3" /><circle cx="12.5" cy="10" r="1.3" /><circle cx="7.5" cy="15" r="1.3" /><circle cx="12.5" cy="15" r="1.3" /></g></svg>
);
/** Lucide “panel-left-open” / “panel-left-close” (ISC): the sidebar toggle */
export const IconSidebarOpen = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...P}>
    <rect width="18" height="18" x="3" y="3" rx="2" />
    <path d="M9 3v18" />
    <path d="m14 9 3 3-3 3" />
  </svg>
);
export const IconSidebarClose = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...P}>
    <rect width="18" height="18" x="3" y="3" rx="2" />
    <path d="M9 3v18" />
    <path d="m16 15-3-3 3-3" />
  </svg>
);
/** Lucide “archive” / “archive-restore” (ISC) */
export const IconArchive = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...P}>
    <rect width="20" height="5" x="2" y="3" rx="1" />
    <path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8" />
    <path d="M10 12h4" />
  </svg>
);
export const IconUnarchive = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...P}>
    <path d="M12 13v8" />
    <path d="M20 8v11a2 2 0 0 1-2 2h-2" />
    <path d="M4 8v11a2 2 0 0 0 2 2h2" />
    <path d="m9 16 3-3 3 3" />
    <rect x="2" y="3" width="20" height="5" rx="1" />
  </svg>
);
/** a drag handle lying down: two rows of three dots */
export const IconGripHorizontal = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true"><g fill="currentColor"><circle cx="5" cy="7.5" r="1.3" /><circle cx="10" cy="7.5" r="1.3" /><circle cx="15" cy="7.5" r="1.3" /><circle cx="5" cy="12.5" r="1.3" /><circle cx="10" cy="12.5" r="1.3" /><circle cx="15" cy="12.5" r="1.3" /></g></svg>
);
export const IconTemplate = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><rect x="3" y="3" width="14" height="14" rx="2" /><path d="M6 7h8M6 10h5M6 13h6" /></svg>
);

export const IconRepeat = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}>
    <path d="M4.5 9.5a5.5 5.5 0 0 1 9.6-3.6L15.5 7.5M15.5 10.5a5.5 5.5 0 0 1-9.6 3.6L4.5 12.5M15.5 3.5v4h-4M4.5 16.5v-4h4" />
  </svg>
);

/** Lucide “layout-dashboard” (ISC) */
export const IconHome = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...P}>
    <rect width="7" height="9" x="3" y="3" rx="1" />
    <rect width="7" height="5" x="14" y="3" rx="1" />
    <rect width="7" height="9" x="14" y="12" rx="1" />
    <rect width="7" height="5" x="3" y="16" rx="1" />
  </svg>
);

/** Lucide “list-todo” (ISC) */
export const IconInbox = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...P}>
    <path d="M13 5h8" />
    <path d="M13 12h8" />
    <path d="M13 19h8" />
    <path d="m3 17 2 2 4-4" />
    <rect x="3" y="4" width="6" height="6" rx="1" />
  </svg>
);

/** Lucide “hourglass” (ISC) */
export const IconHourglass = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...P}>
    <path d="M5 22h14" />
    <path d="M5 2h14" />
    <path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22" />
    <path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2" />
  </svg>
);

/** Lucide “square-kanban” (ISC) */
export const IconBoard = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...P}>
    <rect width="18" height="18" x="3" y="3" rx="2" />
    <path d="M8 7v7" />
    <path d="M12 7v4" />
    <path d="M16 7v9" />
  </svg>
);

export const IconPencil = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M12.5 4.5l3 3L7 16H4v-3l8.5-8.5zM11 6l3 3" /></svg>
);
export const IconTag = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M3.5 4.5v5l7 7 6-6-7-7h-5z" /><circle cx="7" cy="7.5" r="1" /></svg>
);
export const IconStar = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M10 3.2l2.1 4.3 4.7.7-3.4 3.3.8 4.7-4.2-2.2-4.2 2.2.8-4.7-3.4-3.3 4.7-.7z" /></svg>
);
export const IconStarts = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M7 3v2.5M13 3v2.5M16.5 9V6A1.5 1.5 0 0 0 15 4.5H5A1.5 1.5 0 0 0 3.5 6v9A1.5 1.5 0 0 0 5 16.5h3M3.5 8.5h13M11 11v5.5M11 13.75h5.5M14.5 11.75l2 2-2 2" /></svg>
);
export const IconEnds = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M7 3v2.5M13 3v2.5M16.5 8.5V6A1.5 1.5 0 0 0 15 4.5H5A1.5 1.5 0 0 0 3.5 6v9A1.5 1.5 0 0 0 5 16.5h3M3.5 8.5h13M17 11v5.5M10.5 13.75h6M14.5 11.75l2 2-2 2" /></svg>
);
export const IconPin = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M7 3.5h6l-.8 4.5 2.8 2.8V12H5v-1.2L7.8 8zM10 12v4.5" /></svg>
);
export const IconProgress = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M3 14l4.5-4.5 3 3L17 6M12.5 6H17v4.5" /></svg>
);
export const IconBlocked = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><circle cx="10" cy="10" r="7" /><path d="M5.1 5.1l9.8 9.8" /></svg>
);
export const IconSomeday = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M16.5 11.8A7 7 0 1 1 8.2 3.5a5.5 5.5 0 0 0 8.3 8.3z" /></svg>
);
export const IconFilter = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M3.5 5.5h13M6 10h8M8.5 14.5h3" /></svg>
);
export const IconStopwatch = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><circle cx="10" cy="11" r="6" /><path d="M8 2.5h4M10 2.5V5M10 11V8M15 5.5l1 -1" /></svg>
);
export const IconTasks = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><rect x="3" y="3" width="14" height="14" rx="2.5" /><path d="M6.5 10.2l2.4 2.4 4.6-5" /></svg>
);
export const IconNotes = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M4 5h12M4 8.5h12M4 12h12M4 15.5h7" /></svg>
);
/** Lucide “search” (ISC) */
export const IconSearch = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...P}>
    <path d="m21 21-4.34-4.34" />
    <circle cx="11" cy="11" r="8" />
  </svg>
);
export const IconDue = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><circle cx="10" cy="10" r="6.5" /><path d="M10 6.5V10l2.5 1.5" /></svg>
);
export const IconDown = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M10 3.5v9M6 9l4 4 4-4M4 16.5h12" /></svg>
);
export const IconBell = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M5.5 13.5V9a4.5 4.5 0 0 1 9 0v4.5l1.5 1.5h-12z" /><path d="M8.5 17h3" /></svg>
);
export const IconCopy = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><rect x="7" y="7" width="9.5" height="9.5" rx="2" /><path d="M13 7V5a1.5 1.5 0 0 0-1.5-1.5h-6A1.5 1.5 0 0 0 4 5v6.5A1.5 1.5 0 0 0 5.5 13H7" /></svg>
);
export const IconTrash = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M4 6h12M8 6V4.5h4V6M5.5 6l.8 10h7.4l.8-10" /></svg>
);
export const IconSend = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M4 10h11M11 6l4 4-4 4" /></svg>
);
/** "Part of": an item tied to a plan one scale up. */
export const IconUp = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M6 14V6.5h7.5M6 6.5l8 8" /></svg>
);
/** "Broken down": the items one scale down that serve this one. */
export const IconBranch = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><circle cx="6" cy="5" r="1.6" /><circle cx="6" cy="15" r="1.6" /><circle cx="14" cy="15" r="1.6" /><path d="M6 6.6v6.8M6 10h5a3 3 0 0 1 3 3v.4" /></svg>
);
/** Steps of a task. */
export const IconSteps = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M4 5h7M8 10h8M8 15h8M4 5v10h3M4 10h3" /></svg>
);

/** Lucide “calendars” (ISC) */
export const IconYear = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...P}>
    <path d="M12 2v2" />
    <path d="M15.726 21.01A2 2 0 0 1 14 22H4a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2" />
    <path d="M18 2v2" />
    <path d="M2 13h2" />
    <path d="M8 8h14" />
    <rect x="8" y="3" width="14" height="14" rx="2" />
  </svg>
);
/** A link that leaves the planner (opens in a new tab). */
export const IconExternal = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M11.5 4H16v4.5M16 4l-7 7M14 11.5v3a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 4 14.5v-7A1.5 1.5 0 0 1 5.5 6h3" /></svg>
);
/** The small chevron of a button that opens a menu. */
export const IconCaret = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M6 8l4 4 4-4" /></svg>
);
/** Status marks: a check in a circle (working), a triangle with a bang (needs attention), a dash (not in use). */
export const IconOk = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><circle cx="10" cy="10" r="7" /><path d="M7 10.2l2.1 2.1L13.2 8" /></svg>
);
export const IconAlert = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M8.7 3.8a1.5 1.5 0 0 1 2.6 0l5.6 10a1.5 1.5 0 0 1-1.3 2.2H4.4a1.5 1.5 0 0 1-1.3-2.2z" /><path d="M10 8v3.2M10 13.6v.1" /></svg>
);
export const IconDash = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M7 10h6" /></svg>
);
export const IconRefresh = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M15.5 10a5.5 5.5 0 1 1-1.6-3.9M16 3.5V7h-3.5" /></svg>
);
export const IconPause = () => <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="M7 4v12M13 4v12"/></svg>;
export const IconSkip = () => <svg viewBox="0 0 20 20" aria-hidden="true" {...P}><path d="m5 4 8 6-8 6zM15 4v12"/></svg>;
export const IconMapPin = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}>
    <path d="M10 17s5.5-4.6 5.5-8.5a5.5 5.5 0 1 0-11 0C4.5 12.4 10 17 10 17z" />
    <circle cx="10" cy="8.5" r="2" />
  </svg>
);
export const IconLink = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" {...P}>
    <path d="M8.5 11.5l3-3M10.5 6.5l1.8-1.8a2.8 2.8 0 0 1 4 4l-1.8 1.8M9.5 13.5l-1.8 1.8a2.8 2.8 0 0 1-4-4l1.8-1.8" />
  </svg>
);
