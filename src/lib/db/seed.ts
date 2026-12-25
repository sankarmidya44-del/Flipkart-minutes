import type { DbAdapter } from './types';
import { INITIAL_CATEGORIES, INITIAL_DARK_STORE, INITIAL_PRODUCTS } from '@/lib/initialData';
import { hashPassword } from '@/lib/security/crypto';

export async function seedDatabase(db: DbAdapter): Promise<void> {
  const now = new Date().toISOString();

  await db.transaction(async (tx) => {
    // 1. Seed Dark Store
    await tx.execute(
      `INSERT INTO dark_stores (id, name, address, latitude, longitude, is_active, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO NOTHING`,
      [
        INITIAL_DARK_STORE.id,
        INITIAL_DARK_STORE.name,
        INITIAL_DARK_STORE.address,
        INITIAL_DARK_STORE.coordinates.lat,
        INITIAL_DARK_STORE.coordinates.lng,
        true,
        now,
      ]
    );

    // 2. Seed Categories
    for (let i = 0; i < INITIAL_CATEGORIES.length; i++) {
      const cat = INITIAL_CATEGORIES[i];
      await tx.execute(
        `INSERT INTO categories (id, name, slug, icon, badge, sort_order, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           icon = EXCLUDED.icon,
           badge = EXCLUDED.badge,
           sort_order = EXCLUDED.sort_order`,
        [cat.id, cat.name, cat.slug, cat.icon, cat.badge || null, i, now]
      );
    }

    // 3. Seed Products in 50-row batches (fast on both SQLite and PostgreSQL)
    const BATCH_SIZE = 50;
    const COLS_PER_ROW = 15;
    for (let i = 0; i < INITIAL_PRODUCTS.length; i += BATCH_SIZE) {
      const batch = INITIAL_PRODUCTS.slice(i, i + BATCH_SIZE);
      const placeholders: string[] = [];
      const values: unknown[] = [];

      batch.forEach((prod, idx) => {
        const offset = idx * COLS_PER_ROW;
        placeholders.push(
          `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, $${offset + 5}, $${offset + 6}, $${offset + 7}, $${offset + 8}, $${offset + 9}, $${offset + 10}, $${offset + 11}, $${offset + 12}, $${offset + 13}, $${offset + 14}, $${offset + 15})`
        );
        values.push(
          prod.id,
          prod.name,
          prod.description,
          Math.round(prod.price * 100),
          Math.round(Math.max(prod.originalPrice, prod.price) * 100),
          prod.discount || null,
          prod.unit,
          prod.categorySlug,
          prod.imageUrl,
          prod.stock,
          0,
          true,
          Boolean(prod.isFastSelling),
          now,
          now
        );
      });

      await tx.execute(
        `INSERT INTO products (
          id, name, description, price_paise, original_price_paise, discount, unit,
          category_slug, image_url, stock_on_hand, reserved_stock, is_active, is_fast_selling,
          created_at, updated_at
        ) VALUES ${placeholders.join(', ')}
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          description = EXCLUDED.description,
          price_paise = EXCLUDED.price_paise,
          original_price_paise = EXCLUDED.original_price_paise,
          discount = EXCLUDED.discount,
          unit = EXCLUDED.unit,
          category_slug = EXCLUDED.category_slug,
          image_url = EXCLUDED.image_url,
          is_fast_selling = EXCLUDED.is_fast_selling,
          updated_at = EXCLUDED.updated_at`,
        values
      );
    }

    // 4. Seed Operational & Test Accounts (non-production or explicit seed)
    if (process.env.NODE_ENV !== 'production' || process.env.SEED_DEMO_USERS === 'true') {
      const devUsers = [
        {
          id: 'user-customer-1',
          name: 'Rahul Sharma',
          email: 'customer@flipkartminutes.local',
          phone: '+91 98450 12345',
          password: process.env.DEMO_CUSTOMER_PASSWORD || 'Customer@1234',
          role: 'CUSTOMER',
        },
        {
          id: 'user-picker-1',
          name: 'Vikram DarkStore Picker',
          email: 'picker@flipkartminutes.local',
          phone: '+91 98450 22222',
          password: process.env.DEMO_PICKER_PASSWORD || 'Picker@1234',
          role: 'DARK_STORE_PICKER',
        },
        {
          id: 'user-rider-1',
          name: 'Ramesh Kumar',
          email: 'rider@flipkartminutes.local',
          phone: '+91 99887 76655',
          password: process.env.DEMO_RIDER_PASSWORD || 'Rider@1234',
          role: 'DELIVERY_RIDER',
        },
        {
          id: 'user-admin-1',
          name: 'Store Operations Admin',
          email: 'admin@flipkartminutes.local',
          phone: '+91 98450 00001',
          password: process.env.DEMO_ADMIN_PASSWORD || 'Admin@1234',
          role: 'ADMIN',
        },
      ];

      for (const u of devUsers) {
        await tx.execute(
          `INSERT INTO users (id, name, email, phone, password_hash, role, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (email) DO NOTHING`,
          [u.id, u.name, u.email, u.phone, hashPassword(u.password), u.role, now, now]
        );
      }
    }
  });
}
