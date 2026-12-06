/**
 * Seeds sample charging stations with their charging points. Idempotent: upserts
 * stations and points by their unique codes, so it is safe to run on every deploy
 * (`npx prisma db seed`).
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { ChargerStatus, PrismaClient, ConnectorType } from '../src/generated/prisma/client.js';

const { CCS, TYPE2, CHADEMO } = ConnectorType;
const { OUT_OF_SERVICE } = ChargerStatus;

interface PointSeed {
  powerKw: number;
  connectorType: ConnectorType;
  status?: ChargerStatus;
}

/** Points are numbered in order: the first entry is point 1 (code "<station>-1"). */
const stations: {
  code: string;
  name: string;
  address: string;
  city: string;
  latitude: number;
  longitude: number;
  points: PointSeed[];
}[] = [
  {
    code: 'LDN-01',
    name: 'King’s Cross Rapid Hub',
    address: 'York Way, N1C 4AX',
    city: 'London',
    latitude: 51.5355,
    longitude: -0.1243,
    points: [
      { powerKw: 150, connectorType: CCS },
      { powerKw: 150, connectorType: CCS },
      { powerKw: 150, connectorType: CCS },
      { powerKw: 50, connectorType: CHADEMO },
      // Shows a single point out of service at an otherwise working station.
      { powerKw: 22, connectorType: TYPE2, status: OUT_OF_SERVICE },
    ],
  },
  {
    code: 'LDN-02',
    name: 'Battersea Riverside',
    address: 'Circus Road West, SW11 8AL',
    city: 'London',
    latitude: 51.4831,
    longitude: -0.1447,
    points: [
      { powerKw: 50, connectorType: CHADEMO },
      { powerKw: 50, connectorType: CHADEMO },
      { powerKw: 50, connectorType: CCS },
      { powerKw: 50, connectorType: CCS },
    ],
  },
  {
    code: 'MAN-01',
    name: 'Manchester Piccadilly',
    address: 'Store Street, M1 2WD',
    city: 'Manchester',
    latitude: 53.4775,
    longitude: -2.2309,
    points: [
      { powerKw: 22, connectorType: TYPE2 },
      { powerKw: 22, connectorType: TYPE2 },
      { powerKw: 22, connectorType: TYPE2 },
      { powerKw: 22, connectorType: TYPE2 },
    ],
  },
  {
    code: 'EDI-01',
    name: 'Edinburgh Waverley',
    address: 'Market Street, EH1 1BB',
    city: 'Edinburgh',
    latitude: 55.952,
    longitude: -3.1893,
    points: [
      { powerKw: 100, connectorType: CCS },
      { powerKw: 100, connectorType: CCS },
      { powerKw: 100, connectorType: CCS },
      { powerKw: 50, connectorType: CHADEMO },
    ],
  },
  {
    code: 'BRS-01',
    name: 'Bristol Temple Quay',
    address: 'Friary, BS1 6EA',
    city: 'Bristol',
    latitude: 51.4495,
    longitude: -2.5823,
    points: [
      { powerKw: 7, connectorType: TYPE2 },
      { powerKw: 7, connectorType: TYPE2 },
      { powerKw: 7, connectorType: TYPE2 },
      { powerKw: 22, connectorType: TYPE2 },
    ],
  },
  {
    // Shows how the app handles a station that cannot be booked at all.
    code: 'LDN-03',
    name: 'Canary Wharf (maintenance)',
    address: 'Montgomery Square, E14 5AB',
    city: 'London',
    latitude: 51.5049,
    longitude: -0.0195,
    points: [
      { powerKw: 50, connectorType: CCS, status: OUT_OF_SERVICE },
      { powerKw: 50, connectorType: CCS, status: OUT_OF_SERVICE },
      { powerKw: 50, connectorType: CCS, status: OUT_OF_SERVICE },
      { powerKw: 50, connectorType: CCS, status: OUT_OF_SERVICE },
    ],
  },
];

async function main(): Promise<void> {
  const connectionString = process.env['DATABASE_URL'];
  if (!connectionString) {
    throw new Error('DATABASE_URL is not set');
  }

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  try {
    let points = 0;
    for (const { points: pointSeeds, ...site } of stations) {
      const station = await prisma.station.upsert({ where: { code: site.code }, create: site, update: site });
      for (const [index, point] of pointSeeds.entries()) {
        const number = index + 1;
        const data = { ...point, status: point.status ?? ChargerStatus.AVAILABLE, stationId: station.id, number };
        const code = `${station.code}-${number}`;
        await prisma.charger.upsert({ where: { code }, create: { ...data, code }, update: data });
        points++;
      }
    }
    console.log(`Seeded ${stations.length} stations with ${points} charging points.`);
  } finally {
    await prisma.$disconnect();
  }
}

await main();
