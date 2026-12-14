import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { lookup } from "node:dns/promises";
import net from "node:net";
import { authOptions } from "@/lib/auth";

function isPrivateAddress(address) {
  if (net.isIPv4(address)) {
    const [a, b] = address.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  const v6 = address.toLowerCase();
  if (v6.startsWith("::ffff:")) return isPrivateAddress(v6.slice(7));
  return (
    v6 === "::" || v6 === "::1" ||
    v6.startsWith("fc") || v6.startsWith("fd") ||
    v6.startsWith("fe8") || v6.startsWith("fe9") || v6.startsWith("fea") || v6.startsWith("feb")
  );
}

async function isAllowedUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  try {
    const addresses = await lookup(host, { all: true });
    return addresses.length > 0 && addresses.every((a) => !isPrivateAddress(a.address));
  } catch {
    return false;
  }
}

export async function GET(req) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const mediaUrl = searchParams.get("url");
  if (!mediaUrl) return NextResponse.json({ error: "Missing url" }, { status: 400 });
  if (!(await isAllowedUrl(mediaUrl))) {
    return NextResponse.json({ error: "URL not allowed" }, { status: 400 });
  }
  
  try {
    const res = await fetch(mediaUrl, { redirect: "manual" });
    if (!res.ok) throw new Error("Failed to fetch media");
    
    const buffer = await res.arrayBuffer();
    const contentType = res.headers.get("content-type") || "video/mp4";
    const filename = mediaUrl.split("/").pop() || `download_${Date.now()}.mp4`;
    
    return new Response(Buffer.from(buffer), {
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (err) {
    console.error("CORS proxy download error:", err);
    return NextResponse.json({ error: "Failed to fetch media" }, { status: 502 });
  }
}
