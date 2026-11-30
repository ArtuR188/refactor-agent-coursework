import { handleSamples } from '../src/web/handlers';
export async function GET(): Promise<Response> { return handleSamples(); }
