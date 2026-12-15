import Image from "next/image";
import mark from "@/assets/rodavia.png";

export function Brand({ size = 38 }: { size?: number }) {
  return (
    <span className="brand">
      <Image src={mark} width={size} height={size} alt="" unoptimized />
      <span>Rodavía</span>
    </span>
  );
}
