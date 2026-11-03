import { AppConfigService } from '../config/app-config.service';
import { EventBusService } from '../events/event-bus.service';
import { AppLogger } from '../logging/app-logger.service';
import { PrismaService } from '../prisma/prisma.service';
import { OutboxRelay } from './outbox-relay.service';

function relayWith(findMany: jest.Mock) {
  const prisma = { outbox: { findMany, update: jest.fn() } } as unknown as PrismaService;
  const bus = { publish: jest.fn() } as unknown as EventBusService;
  const logger = { setContext: jest.fn(), error: jest.fn() } as unknown as AppLogger;
  const config = { runsBackgroundJobs: false } as unknown as AppConfigService;
  return { relay: new OutboxRelay(prisma, bus, logger, config), logger };
}

describe('OutboxRelay', () => {
  // Regression: an unmigrated database (P2021 "table does not exist") made the scheduled poll
  // reject unhandled, which terminated the process on Node 22.
  it('logs a failed scheduled poll instead of rejecting', async () => {
    const { relay, logger } = relayWith(
      jest.fn().mockRejectedValue(new Error('The table `public.outbox` does not exist')),
    );

    await expect(relay.relayTick()).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ error: 'The table `public.outbox` does not exist' }),
      expect.any(String),
    );
  });

  it('still surfaces the failure to direct callers of relayOnce', async () => {
    const { relay } = relayWith(jest.fn().mockRejectedValue(new Error('db down')));
    await expect(relay.relayOnce()).rejects.toThrow('db down');
  });

  it('runs again after a failed poll', async () => {
    const findMany = jest.fn().mockRejectedValueOnce(new Error('db down')).mockResolvedValueOnce([]);
    const { relay } = relayWith(findMany);

    await relay.relayTick();
    await expect(relay.relayOnce()).resolves.toBe(0);
    expect(findMany).toHaveBeenCalledTimes(2);
  });
});
