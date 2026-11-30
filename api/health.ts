import { handleHealth } from '../src/web/handlers';
export async function GET(): Promise<Response> { return handleHealth(); }
