import type { Milestone } from './progressionContract';

type Artwork = {
  milestone: Milestone;
  name: string;
  primary: string;
  shine: string;
  shadow: string;
  field: string;
  silhouette: 'shield' | 'diamond' | 'hexagon' | 'crest' | 'crown';
  motif: string;
};
// Deliberately hand-drawn silhouettes: the icon is not generated from the number.
// Each level has its own cinematic motif, with increasingly ornate tier frames.
export const badgeArtwork: Artwork[] = [
  {
    milestone: 10,
    name: 'clapper',
    primary: '#C68A56',
    shine: '#FFE2A8',
    shadow: '#7B412C',
    field: '#3F261F',
    silhouette: 'shield',
    motif:
      'M30 43h52v37H30z M30 43l-7-16 50-15 7 17z M34 32l9 7m3-11 9 7m3-11 9 7 M30 53h52 M40 62h32m-32 8h22',
  },
  {
    milestone: 20,
    name: 'ticket',
    primary: '#D49C68',
    shine: '#FFE1B5',
    shadow: '#845034',
    field: '#442C21',
    silhouette: 'shield',
    motif:
      'M27 45q10 0 10-9h46q0 9 10 9v23q-10 0-10 9H37q0-9-10-9z M72 36v41 M48 44l5 9 10 1-7 7 2 10-10-5-9 5 2-10-7-7 10-1z',
  },
  {
    milestone: 30,
    name: 'reel',
    primary: '#DBAD7C',
    shine: '#FFF1C7',
    shadow: '#8A4E37',
    field: '#493025',
    silhouette: 'shield',
    motif:
      'M60 27a29 29 0 1 0 0 58 29 29 0 0 0 0-58z M60 50a6 6 0 1 0 0 12 6 6 0 0 0 0-12z M60 32a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M79 47a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M60 66a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M41 47a7 7 0 1 0 0 14 7 7 0 0 0 0-14z',
  },
  {
    milestone: 40,
    name: 'camera',
    primary: '#B4CBDD',
    shine: '#F4FAFF',
    shadow: '#5F7791',
    field: '#26394B',
    silhouette: 'hexagon',
    motif:
      'M30 49h45v29H30z M75 58l17-10v31L75 68z M41 34a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M64 29a12 12 0 1 0 0 24 12 12 0 0 0 0-24z M45 60h15m-15 8h8',
  },
  {
    milestone: 50,
    name: 'projector',
    primary: '#C7D9E8',
    shine: '#FFFFFF',
    shadow: '#627991',
    field: '#283D4C',
    silhouette: 'hexagon',
    motif:
      'M31 49h44v28H31z M75 55h10v16H75 M37 33a11 11 0 1 0 0 22 11 11 0 0 0 0-22z M63 28a14 14 0 1 0 0 28 14 14 0 0 0 0-28z M85 55l12-6m-12 14h14m-14 8 12 6 M42 77l-5 13m29-13 5 13 M43 62h20',
  },
  {
    milestone: 60,
    name: 'spotlight',
    primary: '#D1DEED',
    shine: '#FFFFFF',
    shadow: '#708AA8',
    field: '#283849',
    silhouette: 'hexagon',
    motif:
      'M41 34l29-7 10 35-29 7z M49 37l12-3 8 27-12 3z M80 35l17-7m-14 18 17-2m-15 12 13 5 M55 69v17m-13 4h27 M31 45l-10 12m18 3-10 12',
  },
  {
    milestone: 70,
    name: 'script',
    primary: '#E4B953',
    shine: '#FFF1B3',
    shadow: '#936222',
    field: '#49381E',
    silhouette: 'crest',
    motif:
      'M38 30h38l9 10v43H38z M76 30v13h9 M47 46h20m-20 9h28m-28 9h22m-22 9h15 M25 75l30-32 6 6-30 32-10 4z',
  },
  {
    milestone: 80,
    name: 'director',
    primary: '#EEC55A',
    shine: '#FFF4B4',
    shadow: '#926523',
    field: '#4C351A',
    silhouette: 'crest',
    motif:
      'M36 29h48v23H36z M36 38h48 M41 52l28 36m10-36L51 88 M38 67h44 M32 53h10m36 0h10 M45 34h30 M47 76h26',
  },
  {
    milestone: 90,
    name: 'trophy',
    primary: '#F4CA62',
    shine: '#FFF6C4',
    shadow: '#A36B21',
    field: '#533A19',
    silhouette: 'crest',
    motif:
      'M42 29h36v23q0 24-18 24T42 52z M42 37H27v12q0 17 18 17m33-29h15v12q0 17-18 17 M60 76v12m-15 0h30 M60 38l4 7 8 1-6 6 2 8-8-4-8 4 2-8-6-6 8-1z',
  },
  {
    milestone: 100,
    name: 'premiere',
    primary: '#F7DA7B',
    shine: '#FFF9D6',
    shadow: '#AC6D22',
    field: '#553A17',
    silhouette: 'crown',
    motif:
      'M60 25l9 21 23 2-18 16 5 23-19-12-19 12 5-23-18-16 23-2z M60 43l5 12 13 1-10 9 3 12-11-7-11 7 3-12-10-9 13-1z',
  },
  {
    milestone: 200,
    name: 'sapphire',
    primary: '#78C9FF',
    shine: '#D2F1FF',
    shadow: '#2B67B6',
    field: '#132E53',
    silhouette: 'diamond',
    motif: 'M60 25l28 27-28 35-28-35z M32 52h56 M60 25L45 52l15 35 15-35z M45 52h30 M60 25v62',
  },
  {
    milestone: 300,
    name: 'emerald',
    primary: '#68DAAC',
    shine: '#DDFFF0',
    shadow: '#258A68',
    field: '#143E38',
    silhouette: 'diamond',
    motif:
      'M46 30h28l16 16v22L74 84H46L30 68V46z M49 42h22l7 9v12l-7 9H49l-7-9V51z M46 30l3 12m25-12-3 12m19 4-12 5m12 17-12-5m-4 21-3-12m-25 12 3-12m-19-4 12-5m-12-17 12 5',
  },
  {
    milestone: 400,
    name: 'ruby',
    primary: '#F58B97',
    shine: '#FFE8E6',
    shadow: '#A74064',
    field: '#4B1F38',
    silhouette: 'diamond',
    motif:
      'M42 34h36l13 21-31 31-31-31z M29 55h62 M42 34l8 21 10 31 10-31 8-21 M42 34h36 M60 34L50 55h20z',
  },
  {
    milestone: 500,
    name: 'amethyst',
    primary: '#C7A7FF',
    shine: '#F4E6FF',
    shadow: '#7951B4',
    field: '#352352',
    silhouette: 'diamond',
    motif:
      'M60 23l25 15 8 26-17 21H44L27 64l8-26z M60 23v18m25-3L72 48m21 16-17 2m0 19-10-15m-22 15 10-15m-27-6 17 2m-9-28 13 10 M60 41l12 7 4 18-10 4H54l-10-4 4-18z',
  },
  {
    milestone: 600,
    name: 'comet',
    primary: '#89C8EF',
    shine: '#F0FBFF',
    shadow: '#5375C8',
    field: '#17284F',
    silhouette: 'crown',
    motif:
      'M76 33a17 17 0 1 0 0 34 17 17 0 0 0 0-34z M62 39L29 73m38-6-33 20m15-24L22 67 M74 42l5 7 8 1-7 5 2 8-8-4-7 4 1-8-6-5 8-1z',
  },
  {
    milestone: 700,
    name: 'orbit',
    primary: '#A4BBFF',
    shine: '#F0F2FF',
    shadow: '#6353B7',
    field: '#272550',
    silhouette: 'crown',
    motif:
      'M60 29a26 26 0 1 0 0 52 26 26 0 0 0 0-52z M31 65c-9-7 12-22 29-25s48-3 37 8c-12 12-24 18-43 24s-35 4-23-7z M60 35l11 13-4 17-19 2-13-12 M84 34l6-8m-64 1 5 8',
  },
  {
    milestone: 800,
    name: 'nebula',
    primary: '#D4A5FF',
    shine: '#FFF1FF',
    shadow: '#8B4CB7',
    field: '#40224F',
    silhouette: 'crown',
    motif:
      'M60 55c21-22 43-13 22 6-27 25-59-8-39-21 13-9 38-7 30 11-6 13-29 7-20 0 M60 24l4 9 9 3-9 3-4 9-4-9-9-3 9-3z M87 76l3 6 6 2-6 2-3 6-2-6-6-2 6-2z M29 37l3 6 6 2-6 2-3 6-2-6-6-2 6-2z',
  },
  {
    milestone: 900,
    name: 'galaxy',
    primary: '#F5B9DC',
    shine: '#FFF0F8',
    shadow: '#AA5899',
    field: '#49264A',
    silhouette: 'crown',
    motif:
      'M61 60c-4-5 2-12 10-8 12 6-5 21-21 14-28-12 6-43 30-22 29 25-21 60-47 34 M61 50c7 1 10-3 7-8 M56 30l3 9 10 3-10 3-3 9-4-9-9-3 9-3z M86 21l3 8 8 3-8 3-3 8-3-8-8-3 8-3z M29 32l4 8 8 4-8 3-4 8-3-8-8-3 8-4z',
  },
  {
    milestone: 1000,
    name: 'legend',
    primary: '#FFDA92',
    shine: '#FFF9D7',
    shadow: '#A571CF',
    field: '#3B254F',
    silhouette: 'crown',
    motif:
      'M60 25l10 23 25 3-19 17 6 24-22-13-22 13 6-24-19-17 25-3z M60 43l6 14 15 1-12 11 4 14-13-8-13 8 4-14-12-11 15-1z M22 32l9-9 9 9-9 8z M80 32l9-9 9 9-9 8z',
  },
];
export const framePaths = {
  shield: 'M60 5 107 22 107 67 Q104 104 60 123 16 104 13 67V22Z',
  hexagon: 'M60 5 110 34v50l-50 40L10 84V34Z',
  crest: 'M60 5 76 13 101 12 109 36v44L92 102 60 124 28 102 11 80V36l8-24 25 1Z',
  diamond: 'M60 3 114 38l-9 53-45 34-45-34L6 38Z',
  crown: 'M60 4 80 13 98 8 108 29 115 43 108 83 94 102 60 126 26 102 12 83 5 43 12 29 22 8 40 13Z',
};
