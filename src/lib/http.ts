import { NextResponse } from "next/server";

export async function parseJsonBody(
  request: Request
): Promise<{ data: unknown; errorResponse?: never } | { data?: never; errorResponse: NextResponse }> {
  try {
    const data = await request.json();
    return { data };
  } catch {
    return {
      errorResponse: NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      ),
    };
  }
}
