// How to get a GEMI key, for the answers and the widget to say alike.

/** Where a person applies for a key; GEMI sends it once it approves them. */
export const GEMI_KEY_URL = "https://opendata.businessportal.gr/register";

/** For the model to pass on when an answer lacks GEMI's part. */
export const GEMI_KEY_HELP = `Tell the person a key is free: they apply at ${GEMI_KEY_URL} and, once GEMI approves it, set it as GEMI_API_KEY in their client's settings for mitroo and restart the client.`;
