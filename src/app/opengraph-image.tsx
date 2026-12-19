import { ImageResponse } from "next/og";
import { BRAND_KHAKI, BRAND_OAT } from "@/lib/brand";

export const alt = "QKit | Run your booth, not the queue";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        padding: 96,
        background: BRAND_KHAKI,
        color: BRAND_OAT,
        fontFamily: "Georgia, 'Times New Roman', serif",
      }}
    >
      <div style={{ fontSize: 168, fontWeight: 700, lineHeight: 1 }}>QKit</div>
      <div style={{ fontSize: 56, marginTop: 32 }}>
        Run your booth, not the queue
      </div>
    </div>,
    { ...size },
  );
}
