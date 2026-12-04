/**
 * Seeds sample chargers. Idempotent: upserts by the unique `code`, so it is
 * safe to run on every deploy (`npx prisma db seed`).
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { ChargerStatus, PrismaClient, ConnectorType } from '../src/generated/prisma/client.js';

const chargers = [
  {
    code: 'LDN-01',
    name: 'King’s Cross Rapid Hub',
    address: 'York Way, N1C 4AX',
    city: 'London',
    latitude: 51.5355,
    longitude: -0.1243,
    powerKw: 150,
    connectorType: ConnectorType.CCS,
  },
  {
    code: 'LDN-02',
    name: 'Battersea Riverside',
    address: 'Circus Road West, SW11 8AL',
    city: 'London',
    latitude: 51.4831,
    longitude: -0.1447,
    powerKw: 50,
    connectorType: ConnectorType.CHADEMO,
  },
  {
    code: 'MAN-01',
    name: 'Manchester Piccadilly',
    address: 'Store Street, M1 2WD',
    city: 'Manchester',
    latitude: 53.4775,
    longitude: -2.2309,
    powerKw: 22,
    connectorType: ConnectorType.TYPE2,
  },
  {
    code: 'EDI-01',
    name: 'Edinburgh Waverley',
    address: 'Market Street, EH1 1BB',
    city: 'Edinburgh',
    latitude: 55.952,
    longitude: -3.1893,
    powerKw: 100,
    connectorType: ConnectorType.CCS,
  },
  {
    code: 'BRS-01',
    name: 'Bristol Temple Quay',
    address: 'Friary, BS1 6EA',
    city: 'Bristol',
    latitude: 51.4495,
    longitude: -2.5823,
    powerKw: 7,
    connectorType: ConnectorType.TYPE2,
  },
  {
    // Shows how the app handles a charger that cannot be booked.
    code: 'LDN-03',
    name: 'Canary Wharf (maintenance)',
    address: 'Montgomery Square, E14 5AB',
    city: 'London',
    latitude: 51.5049,
    longitude: -0.0195,
    powerKw: 50,
    connectorType: ConnectorType.CCS,
    status: ChargerStatus.OUT_OF_SERVICE,
  },
];

async function main(): Promise<void> {
  const connectionString = process.env['DATABASE_URL'];
  if (!connectionString) {
    throw new Error('DATABASE_URL is not set');
  }

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  try {
    for (const charger of chargers) {
      await prisma.charger.upsert({
        where: { code: charger.code },
        create: charger,
        update: charger,
      });
    }
    console.log(`Seeded ${chargers.length} chargers.`);
  } finally {
    await prisma.$disconnect();
  }
}

await main();
