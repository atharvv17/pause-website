// Weekly: renew the Instagram token (they expire after 60 days) so DMs keep flowing into Pause Studio.
import { refreshIgToken } from "../lib/crm.mjs";

export default async () => {
  try { console.log("ig-refresh:", await refreshIgToken()); }
  catch (e) { console.error(e.message); }
};

export const config = { schedule: "@weekly" };
