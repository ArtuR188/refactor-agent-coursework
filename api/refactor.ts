import { handleRefactorPost } from '../src/web/handlers';
export async function POST(request: Request): Promise<Response> { return handleRefactorPost(request); }
