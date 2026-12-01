import { handleSamples } from '../src/web/handlers.js';
export async function GET(): Promise<Response> { return handleSamples(); }
