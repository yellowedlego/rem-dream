// 북극성 표식: 전시 별자리 가운데의 북극성(= 우리 AI)과 같은 모양.
// 대화 화면에서 답을 만드는 동안 말풍선 왼쪽에 떠서 "생각하는 중" 동작을 한다:
// 큰 빛살은 천천히 돌고, 작은 빛살은 반대로 돌고, 가운데는 숨 쉬듯 밝아지고, 작은 불씨 하나가 둘레를 돈다.
import styles from "./PolarisMark.module.css";

export default function PolarisMark({ size = 40, thinking = false }: { size?: number; thinking?: boolean }) {
  return (
    <svg
      className={styles.mark}
      data-thinking={thinking ? "" : undefined}
      width={size}
      height={size}
      viewBox="-40 -40 80 80"
      aria-hidden="true"
    >
      <circle className={styles.halo} r={26} />
      <g className={styles.spikes}>
        <path d="M0 -34 L3.2 -3.2 L34 0 L3.2 3.2 L0 34 L-3.2 3.2 L-34 0 L-3.2 -3.2 Z" />
      </g>
      <g className={styles.spikesSmall}>
        <path d="M0 -14 L1.6 -1.6 L14 0 L1.6 1.6 L0 14 L-1.6 1.6 L-14 0 L-1.6 -1.6 Z" transform="rotate(45)" />
      </g>
      <circle className={styles.core} r={4.6} />
      <g className={styles.orbit}>
        <circle className={styles.spark} cx={0} cy={-22} r={2.1} />
      </g>
    </svg>
  );
}
