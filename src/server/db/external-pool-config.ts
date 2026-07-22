import { Connector, IpAddressTypes } from '@google-cloud/cloud-sql-connector'
import type { PoolConfig } from 'pg'
import { resolveSsl } from './ssl'

let connector: Connector | undefined

/**
 * On GCP (CLOUD_SQL_INSTANCE_CONNECTION_NAME set), connects via the Cloud
 * SQL connector — an IAM-authorized, encrypted mTLS tunnel that needs no
 * authorized-networks allowlisting on the instance, since Cloud Run's
 * egress IPs aren't static. Everywhere else (local Docker, CI), a plain
 * EXTERNAL_DATABASE_URL connection string is used instead.
 */
export async function getExternalPoolConfig(): Promise<PoolConfig> {
  const instanceConnectionName = process.env.CLOUD_SQL_INSTANCE_CONNECTION_NAME

  if (instanceConnectionName) {
    connector = new Connector()
    const { stream } = await connector.getOptions({
      instanceConnectionName,
      ipType: IpAddressTypes.PUBLIC,
    })
    return {
      stream,
      user: process.env.EXTERNAL_DB_USER!,
      password: process.env.EXTERNAL_DB_PASSWORD!,
      database: process.env.EXTERNAL_DB_NAME!,
    }
  }

  const url = process.env.EXTERNAL_DATABASE_URL!
  return { connectionString: url, ssl: resolveSsl(url) }
}

/** Stops the connector's background cert-refresh timers — needed for short-lived scripts (migrations) to exit cleanly; the long-lived server process never calls this. */
export function closeExternalConnector(): void {
  connector?.close()
}
