import { useEffect, useState } from "react";
import styles from "./Avatar.module.css";

interface Props {
  photo: string | null;
  name: string;
  /** 가로 길이(px). 증명사진 모양이면 세로는 4/3 배 */
  size?: number;
  /** circle = 동그란 아바타, id = 증명사진 규격(3:4) 직사각형 */
  shape?: "circle" | "id";
}

/** 장식용 아바타. 사진이 없으면 이름 첫 글자를 표면색 위에 보인다. */
export function Avatar({ photo, name, size = 40, shape = "circle" }: Props) {
  const height = shape === "id" ? Math.round((size * 4) / 3) : size;
  const style = { width: size, height, fontSize: Math.round(size * 0.42) };
  const cls = `${styles.avatar} ${shape === "id" ? styles.idPhoto : ""}`;
  // 사진 파일을 못 불러오면 첫 글자로 (AI 캐릭터 사진은 저장소에 없어 서버에 파일이 없을 수 있다)
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [photo]);
  if (photo && !failed) {
    return <img className={cls} src={photo} alt="" aria-hidden="true" style={style} data-photo-shape={shape} onError={() => setFailed(true)} />;
  }
  const initial = [...name.trim()][0] ?? "?";
  return (
    <span className={`${cls} ${styles.fallback}`} aria-hidden="true" style={style} data-photo-shape={shape}>
      {initial}
    </span>
  );
}
