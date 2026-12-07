import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { validatePincodeWithShiprocket } from "@/lib/shiprocket";

export async function GET(request: Request) {
  const auth = await requireSession();
  if (auth.errorResponse) return auth.errorResponse;

  const { searchParams } = new URL(request.url);
  const pincode = searchParams.get("pincode") ?? "";

  try {
    const result = await validatePincodeWithShiprocket(pincode);
    return NextResponse.json(result);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Shiprocket pincode check failed.";
    return NextResponse.json(
      { valid: false, configured: true, pincode, message },
      { status: 400 }
    );
  }
}
