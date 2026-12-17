// Larger, silhouetted, non-blue low-poly 3D SVG icons (zero WebGL lag, high contrast over navy/cyan map)

export function lowPolyShelterSvg(inScope = true): string {
  const roofL = inScope ? "#6ee7b7" : "#475569";
  const roofR = inScope ? "#10b981" : "#334155";
  const wallL = inScope ? "#059669" : "#1e293b";
  const wallR = inScope ? "#065f46" : "#0f172a";
  const door = inScope ? "#fef08a" : "#475569";
  return `<svg width="26" height="26" viewBox="0 0 24 24" style="filter:drop-shadow(0 3px 5px rgba(0,0,0,0.65))">
    <ellipse cx="12" cy="21" rx="7.5" ry="2.2" fill="rgba(0,0,0,0.5)"/>
    <polygon points="12,2.5 2.5,10 12,13.5" fill="${roofL}"/>
    <polygon points="12,2.5 21.5,10 12,13.5" fill="${roofR}"/>
    <polygon points="4,10.5 12,13.5 12,20.5 4,17" fill="${wallL}"/>
    <polygon points="20,10.5 12,13.5 12,20.5 20,17" fill="${wallR}"/>
    <polygon points="14.2,14.8 17.8,13.4 17.8,18.2 14.2,19.4" fill="${door}"/>
  </svg>`;
}

export function lowPolyClinicSvg(inScope = true): string {
  const roof = inScope ? "#ffffff" : "#475569";
  const left = inScope ? "#e2e8f0" : "#334155";
  const right = inScope ? "#94a3b8" : "#1e293b";
  const cross = inScope ? "#ef4444" : "#64748b";
  return `<svg width="26" height="26" viewBox="0 0 24 24" style="filter:drop-shadow(0 3px 5px rgba(0,0,0,0.7))">
    <ellipse cx="12" cy="21" rx="7.5" ry="2.2" fill="rgba(0,0,0,0.5)"/>
    <polygon points="12,3 20.5,7.5 12,12 3.5,7.5" fill="${roof}"/>
    <polygon points="3.5,7.5 12,12 12,20 3.5,15.5" fill="${left}"/>
    <polygon points="20.5,7.5 12,12 12,20 20.5,15.5" fill="${right}"/>
    <path d="M12 5.4V9.6M9.9 7.5H14.1" stroke="${cross}" stroke-width="2" stroke-linecap="round"/>
  </svg>`;
}

// Clear 3D Rescue Van in vibrant Safety Orange & White (pops cleanly off blue map)
export function lowPolyVanSvg(inScope = true, busy = false): string {
  const roof = !inScope ? "#64748b" : "#fffbeb";
  const body = !inScope ? "#475569" : busy ? "#f59e0b" : "#fb923c";
  const shade = !inScope ? "#334155" : busy ? "#b45309" : "#c2410c";
  const glass = "#0f172a";
  const stripe = !inScope ? "#64748b" : "#ffffff";
  return `<svg width="28" height="28" viewBox="0 0 28 28" style="filter:drop-shadow(0 3px 5px rgba(0,0,0,0.75))">
    <ellipse cx="14" cy="23.5" rx="10" ry="2.5" fill="rgba(0,0,0,0.52)"/>
    <!-- Roof & Hood -->
    <polygon points="12,6 23,10 17,13.5 6,9.5" fill="${roof}"/>
    <polygon points="23,10 25,13 18.5,16.5 17,13.5" fill="${body}"/>
    <!-- Side Body & Front Cab -->
    <polygon points="6,9.5 17,13.5 17,20 6,16" fill="${body}"/>
    <polygon points="17,13.5 25,13 25,18.5 17,20" fill="${shade}"/>
    <!-- Windshield & Side Stripe -->
    <polygon points="17.8,14 23.6,13.6 22.8,16.2 17.8,16.7" fill="${glass}" opacity="0.82"/>
    <line x1="7.5" y1="13" x2="15.5" y2="16" stroke="${stripe}" stroke-width="1.3" stroke-linecap="round"/>
    <!-- Dark Wheels -->
    <circle cx="9.5" cy="18.2" r="2" fill="#090d14"/>
    <circle cx="19.5" cy="19.8" r="2" fill="#090d14"/>
  </svg>`;
}

// High-urgency 3D Red Siren Beacon Sphere + Base Circle (paired with animated ping halo)
export function lowPolySosGemSvg(inScope = true): string {
  const hi = inScope ? "#fecaca" : "#64748b";
  const mid = inScope ? "#ef4444" : "#475569";
  const dark = inScope ? "#991b1b" : "#334155";
  const base = inScope ? "rgba(239,68,68,0.35)" : "rgba(71,85,105,0.2)";
  return `<svg width="26" height="26" viewBox="0 0 24 24" style="filter:drop-shadow(0 0 9px rgba(239,68,68,0.9))">
    <circle cx="12" cy="12" r="10.5" fill="${base}"/>
    <polygon points="12,3 5,11 12,13.5" fill="${hi}"/>
    <polygon points="12,3 19,11 12,13.5" fill="${mid}"/>
    <polygon points="5,11 12,13.5 12,21" fill="${mid}"/>
    <polygon points="19,11 12,13.5 12,21" fill="${dark}"/>
    <circle cx="12" cy="11.5" r="2" fill="#ffffff" opacity="0.9"/>
  </svg>`;
}

// Clear 3D Gold-Amber Person + Blanket Dome Silhouette (reads unmistakably as Unhoused Person in Need)
export function lowPolyUnhousedSvg(inScope = true): string {
  const badgeL = inScope ? "#fde047" : "#64748b";
  const badgeR = inScope ? "#eab308" : "#475569";
  const shadow = inScope ? "#a16207" : "#334155";
  const figure = "#1e1b18";
  return `<svg width="24" height="24" viewBox="0 0 24 24" style="filter:drop-shadow(0 3px 4px rgba(0,0,0,0.7))">
    <ellipse cx="12" cy="21.5" rx="6.5" ry="2" fill="rgba(0,0,0,0.45)"/>
    <polygon points="12,2.5 3.5,10.5 12,13" fill="${badgeL}"/>
    <polygon points="12,2.5 20.5,10.5 12,13" fill="${badgeR}"/>
    <polygon points="3.5,10.5 12,13 12,20.5 5,17" fill="${badgeR}"/>
    <polygon points="20.5,10.5 12,13 12,20.5 19,17" fill="${shadow}"/>
    <!-- Wrapped / Seated Person Icon -->
    <circle cx="12" cy="9.2" r="1.9" fill="${figure}"/>
    <path d="M8.8 15.8c.3-2.1 1.6-3.2 3.2-3.2s2.9 1.1 3.2 3.2H8.8z" fill="${figure}"/>
  </svg>`;
}

// High-Contrast Magenta-Violet 3D Volunteer Pin (zero blue blending)
export function lowPolyVolunteerSvg(inScope = true): string {
  const hi = inScope ? "#f5d0fe" : "#475569";
  const mid = inScope ? "#e879f9" : "#334155";
  const dark = inScope ? "#a21caf" : "#1e293b";
  return `<svg width="19" height="19" viewBox="0 0 24 24" style="filter:drop-shadow(0 2px 4px rgba(0,0,0,0.65))">
    <ellipse cx="12" cy="20.8" rx="4.5" ry="1.6" fill="rgba(0,0,0,0.42)"/>
    <polygon points="12,3 5.5,11 12,13.5" fill="${hi}"/>
    <polygon points="12,3 18.5,11 12,13.5" fill="${mid}"/>
    <polygon points="5.5,11 12,13.5 12,19.5" fill="${mid}"/>
    <polygon points="18.5,11 12,13.5 12,19.5" fill="${dark}"/>
    <circle cx="12" cy="9.6" r="1.6" fill="#2e1065"/>
  </svg>`;
}
