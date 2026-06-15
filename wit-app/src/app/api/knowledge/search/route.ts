import {NextResponse} from "next/server";
import {searchKnowledge} from "@/lib/knowledge/retriever";

// POST /api/knowledge/search — hybrid vector + keyword search
export async function POST(request: Request) {
  const body = await request.json();
  const {query, projectId, topK} = body;

  if (!query || !projectId) {
    return NextResponse.json(
      {error: "query and projectId are required"},
      {status: 400},
    );
  }

  const {results, formattedContext} = await searchKnowledge(
    query,
    projectId,
    {topK: topK ?? 8, maxChars: 8000},
  );

  return NextResponse.json({results, formattedContext});
}
