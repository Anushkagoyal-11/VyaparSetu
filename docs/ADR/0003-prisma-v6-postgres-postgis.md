# ADR 0003: Pinned Toolchain Versions (Prisma 6.19.x, NestJS 11.2.x, TypeScript 5.9.x)

- **Status**: Accepted
- **Date**: 2026-12-10

## Context

At project initialization:

- `prisma@latest` points to `8.0.0-rc.42` (release candidate), whereas `6.19.3` is mature and production-tested with standard `DATABASE_URL` pooling.
- `typescript@latest` (`7.0.2`) breaks `eslint-config-next` (`<6.1.0`) and `ts-jest` (`<7`) peer ranges, whereas `~5.9.3` satisfies every package cleanly.
- `@nestjs/core@12` ships ESM-only with `import.meta.url`, requiring experimental VM module flags in Jest across a CommonJS workspace, whereas `@nestjs/*@11.2.12` (Express 5) runs natively in CommonJS with `ts-jest` and Node 24.

## Decision

Pin `prisma` and `@prisma/client` to `^6.19.3`, `@nestjs/*` to `^11.2.12`, and `typescript` to `~5.9.3` on PostgreSQL 16 with PostGIS (`postgis/postgis:16-3.4-alpine`).

## Consequences

- Zero RC instability, zero experimental Jest VM flags, and clean peer-dependency resolution across NestJS, Next.js 16, Prisma, BullMQ, and Jest.
- Major version upgrades will be evaluated in dedicated ADRs once Jest/ESLint/Next ecosystems align.
