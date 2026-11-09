const paths = {
  camera: "M4 7h4l2-3h4l2 3h4a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  image: "M4 4h16v16H4z M4 16l5-5 4 4 2-2 5 5 M16 8h.01",
  imageAdd: "M14 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-9M4 16l5-5 4 4 2-2 5 5M8 8h.01M18 5h5m-2.5-2.5v5",
  menu: "M4 6h16M4 12h16M4 18h16",
  upload: "M12 16V4m-5 5 5-5 5 5 M4 16v4h16v-4",
  download: "M12 4v12m-5-5 5 5 5-5 M4 16v4h16v-4",
  arrow: "M4 12h15m-6-6 6 6-6 6",
  shield: "M12 22s8-4 8-11V6l-8-4-8 4v5c0 7 8 11 8 11Z M9 12l2 2 4-4",
  scan: "M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5 M7 12h10",
  clock: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z M12 7v5l3 2",
  pin: "M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z M14 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
  check: "m5 12 5 5L20 7",
  external: "M13 4h7v7m0-7-9 9 M10 4H4v16h16v-6",
  info: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z M12 11v6m0-10h.01",
} as const;

export function Icon({ name, size = 20 }: { name: keyof typeof paths; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
