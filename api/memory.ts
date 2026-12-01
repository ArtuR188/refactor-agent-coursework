import { handleMemoryGet, handleMemoryPost } from '../src/web/handlers.js';
export async function GET(): Promise<Response> { return handleMemoryGet(); }
export async function POST(request: Request): Promise<Response> { return handleMemoryPost(request); }
