/**
 * One rhythm for every table (docs/DESIGN.md § Tableaux): a 48 px header, cells of 24 px lines
 * (badges and links included) with an optional 20 px second line, actions centred on the row.
 */
export const tableHead = 'bg-muted text-left text-sm font-medium text-muted-foreground';
export const headCell = 'h-12 whitespace-nowrap px-4 align-middle font-medium first:pl-6';
export const cell = 'px-4 py-3 align-top leading-6 first:pl-6';
/** Icon buttons (size-11), centred on the row */
export const actionCell = 'px-4 align-middle';
/** The second line of a cell: « séance du 4 décembre », « Espèces » */
export const subLine = 'block text-sm leading-5 text-muted-foreground';
