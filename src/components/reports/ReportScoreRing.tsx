'use client';

import React from 'react';

interface ReportScoreRingProps {
  /** 0–100 percentage score */
  percent: number;
  /** Primary grade code e.g. A1, B2, or '—' when awaiting papers */
  gradeCode: string;
  /** Score caption e.g. '82/100' or '82%' */
  scoreText: string;
  /** Ring stroke color (hex, html2canvas-safe) */
  strokeColor: string;
  /** Track background color (hex) */
  trackColor: string;
  /** Grade text color (hex) */
  textColor: string;
  /** Subtext color (hex) */
  subTextColor: string;
  size?: number;
}

/**
 * Print- and html2canvas-safe inline SVG radial progress ring so parents
 * grasp the child's /100 academic standing in a single glance.
 */
export function ReportScoreRing({
  percent,
  gradeCode,
  scoreText,
  strokeColor,
  trackColor,
  textColor,
  subTextColor,
  size = 112,
}: ReportScoreRingProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const strokeWidth = 9;
  const r = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * r;
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div
      style={{
        position: 'relative',
        width: size,
        height: size,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        margin: '0 auto',
      }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        style={{ transform: 'rotate(-90deg)', display: 'block' }}
        aria-hidden="true"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={trackColor}
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
        />
      </svg>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          lineHeight: 1.05,
        }}
      >
        <h3
          style={{
            fontSize: 32,
            fontWeight: 900,
            color: textColor,
            margin: 0,
            letterSpacing: '-0.03em',
          }}
        >
          {gradeCode}
        </h3>
        <span
          style={{
            fontSize: 12,
            fontWeight: 800,
            color: subTextColor,
            marginTop: 2,
          }}
        >
          {scoreText}
        </span>
      </div>
    </div>
  );
}
