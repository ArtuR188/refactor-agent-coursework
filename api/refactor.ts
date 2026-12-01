import { handleRefactorPost } from '../src/web/handlers.js';
export async function POST(request: Request): Promise<Response> { return handleRefactorPost(request); }
