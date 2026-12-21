type Err = { code?: string; message?: string };

// True when a query failed because a table, column or function does not exist (a migration has not been run yet).
export const isMissing = (e: Err | null | undefined) => Boolean(e && (e.code === "42P01" || e.code === "PGRST205" || e.code === "42703" || e.code === "PGRST204" || e.code === "PGRST202" || /Could not find the (table|column|function)|does not exist/i.test(e.message ?? "")));
