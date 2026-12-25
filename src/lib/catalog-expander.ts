import type { Product } from '@/types';

export type BaseCatalogProduct = Omit<
  Product,
  'pricePaise' | 'originalPricePaise' | 'stockOnHand' | 'reservedStock'
>;

interface CategoryVariantTemplate {
  brands: string[];
  editions: Array<{ label: string; unitSuffix?: string; priceFactor: number }>;
}

const CATEGORY_TEMPLATES: Record<string, CategoryVariantTemplate> = {
  'dairy-bread-eggs': {
    brands: ['Amul', 'Mother Dairy', 'Nandini', 'Milky Mist', 'Country Delight', 'Britannia', 'Epigamia', 'Nestle'],
    editions: [
      { label: 'Classic Pack', priceFactor: 1.0 },
      { label: 'Family Value Pack', unitSuffix: '2x Pack', priceFactor: 1.85 },
      { label: 'Low Fat Slim', priceFactor: 1.05 },
      { label: 'Farm Gold Reserve', priceFactor: 1.15 },
      { label: 'High Protein', priceFactor: 1.2 },
      { label: 'A2 Pure Organic', priceFactor: 1.3 },
      { label: 'Fresh Morning Edition', priceFactor: 0.95 },
      { label: 'Mini Trial Pack', unitSuffix: 'Half Pack', priceFactor: 0.6 },
      { label: 'Cafe Barista Blend', priceFactor: 1.1 },
      { label: 'Probiotic Rich', priceFactor: 1.12 },
    ],
  },
  munchies: {
    brands: ["Lay's", 'Haldirams', 'Bikaji', 'Bingo!', 'Kurkure', 'Doritos', 'Pringles', 'Happilo', 'Act II', 'Makino'],
    editions: [
      { label: 'Classic Masala', priceFactor: 1.0 },
      { label: 'Fiery Peri Peri', priceFactor: 1.1 },
      { label: 'Tangy Tomato', priceFactor: 1.0 },
      { label: 'Cream & Onion', priceFactor: 1.05 },
      { label: 'Roasted Himalayan Salt', priceFactor: 1.15 },
      { label: 'Party Mega Pack', unitSuffix: '2x Combo', priceFactor: 1.8 },
      { label: 'Baked & Crispy', priceFactor: 1.12 },
      { label: 'Spicy Schezwan', priceFactor: 1.08 },
      { label: 'Cheese Burst', priceFactor: 1.18 },
      { label: 'Pocket Saver Pack', unitSuffix: 'Mini Pack', priceFactor: 0.7 },
    ],
  },
  drinks: {
    brands: ['Tropicana', 'Real Fruit Power', 'B Natural', 'Raw Pressery', 'Paper Boat', 'Minute Maid', 'Coca-Cola', 'Sprite'],
    editions: [
      { label: 'Chilled 1L Tetra', unitSuffix: '1 Litre', priceFactor: 1.0 },
      { label: 'No Added Sugar', priceFactor: 1.12 },
      { label: 'Cold-Pressed Glass', unitSuffix: '250 ml', priceFactor: 0.8 },
      { label: 'Ginger Mint Twist', priceFactor: 1.05 },
      { label: 'Family 2-Pack', unitSuffix: '2 x 1L', priceFactor: 1.85 },
      { label: 'Pulpy Fruit Crush', priceFactor: 1.08 },
      { label: 'Vitamin C Boost', priceFactor: 1.06 },
      { label: 'Zero Calorie Sparkling', priceFactor: 1.02 },
    ],
  },
  'biryani-meals': {
    brands: ['Behrouz', 'Nizam Kitchen', 'Paradise Dum', 'Biryani Blues', 'Kesar Handi', 'Royal Bawarchi', 'Dakshin Rasoi'],
    editions: [
      { label: 'Regular Handi + Raita', unitSuffix: '400 g', priceFactor: 1.0 },
      { label: 'Double Masala Boneless', unitSuffix: '450 g', priceFactor: 1.18 },
      { label: 'Jumbo Family Bucket', unitSuffix: '900 g (Serves 2-3)', priceFactor: 1.9 },
      { label: 'Extra Ghee & Saffron', unitSuffix: '450 g', priceFactor: 1.15 },
      { label: 'Spicy Mirchi Salan Combo', unitSuffix: '500 g Combo', priceFactor: 1.12 },
      { label: 'Matka Earthen Pot', unitSuffix: '500 g Pot', priceFactor: 1.22 },
      { label: 'Mini Solo Bowl', unitSuffix: '280 g', priceFactor: 0.75 },
      { label: 'Kebab & Biryani Meal', unitSuffix: '550 g + 2 Kebabs', priceFactor: 1.35 },
      { label: 'Gulab Jamun Meal Combo', unitSuffix: '480 g + Dessert', priceFactor: 1.25 },
    ],
  },
  'instant-food': {
    brands: ['Maggi', 'Sunfeast YiPPee!', 'MTR', 'Knorr', "Ching's", 'Quaker', 'Saffola', 'Kellogg’s', 'Nissin', 'Top Ramen'],
    editions: [
      { label: 'Classic Home Style', priceFactor: 1.0 },
      { label: '2X Spice Fire', priceFactor: 1.08 },
      { label: 'Cheesy Italiano', priceFactor: 1.2 },
      { label: 'Multi-Grain Atta', priceFactor: 1.15 },
      { label: 'Value 6-Pack', unitSuffix: 'Pack of 6', priceFactor: 1.55 },
      { label: 'Instant Hot Cup', unitSuffix: 'Ready Cup', priceFactor: 0.85 },
      { label: 'Korean Kimchi Ramen', priceFactor: 1.3 },
      { label: 'High-Fiber Breakfast', priceFactor: 1.12 },
      { label: 'Kids Mild Curry', priceFactor: 0.98 },
      { label: 'Super Saver Family Box', unitSuffix: 'Pack of 8', priceFactor: 1.9 },
      { label: 'Roasted Garlic Herb', priceFactor: 1.06 },
      { label: 'Pepper Manchurian', priceFactor: 1.1 },
    ],
  },
  'fruits-vegetables': {
    brands: ['Fresho', 'Organic Tattva', 'Farm2Home', 'GreenBasket', 'Himalayan Harvest', 'Sahyadri Farms', 'Deccan Fresh'],
    editions: [
      { label: 'Handpicked Grade A', priceFactor: 1.0 },
      { label: 'Certified Organic', priceFactor: 1.25 },
      { label: 'Value 1 kg Bag', unitSuffix: '1 kg', priceFactor: 1.6 },
      { label: 'Pre-Washed & Cut', unitSuffix: '250 g Ready', priceFactor: 1.1 },
      { label: 'Family 2 kg Crate', unitSuffix: '2 kg', priceFactor: 2.3 },
      { label: 'Hydroponic Residue-Free', priceFactor: 1.3 },
      { label: 'Salad Fresh Pick', priceFactor: 0.95 },
      { label: 'Premium Export Quality', priceFactor: 1.2 },
      { label: 'Daily Kitchen Saver', priceFactor: 0.88 },
      { label: 'Sweet Ripe Selection', priceFactor: 1.05 },
    ],
  },
  'ice-creams': {
    brands: ['Kwality Walls', 'Baskin Robbins', 'Amul', 'NIC Natural', 'Havmor', 'Magnum', 'Cadbury', 'Ferrero', 'Haldirams', 'Lindt'],
    editions: [
      { label: 'Classic Scoop Tub', unitSuffix: '500 ml', priceFactor: 1.0 },
      { label: 'Double Choco Fudge', priceFactor: 1.15 },
      { label: 'Roasted Almond Crunch', priceFactor: 1.22 },
      { label: 'Belgian Dark 70%', priceFactor: 1.25 },
      { label: 'Sugar-Free Delight', priceFactor: 1.18 },
      { label: 'Party Family Pack', unitSuffix: '1 Litre', priceFactor: 1.75 },
      { label: 'Salted Caramel Swirl', priceFactor: 1.12 },
      { label: 'Saffron Kesar Pista', priceFactor: 1.2 },
      { label: 'Hazelnut Praline', priceFactor: 1.28 },
      { label: 'Mini Gift Assortment', priceFactor: 1.4 },
      { label: 'Madagascar Vanilla', priceFactor: 0.95 },
      { label: 'Choco Lava Cup', priceFactor: 0.85 },
    ],
  },
  'dresses-fashion': {
    brands: ['Tokyo Talkies', 'Aurelia', 'W for Woman', 'Fabindia', 'Biba', 'Zara Inspired', 'Vero Moda', 'Libas'],
    editions: [
      { label: 'Rose Pink (Size S)', unitSuffix: 'Short • Size S', priceFactor: 0.95 },
      { label: 'Emerald Green (Size M)', unitSuffix: 'Long • Size M', priceFactor: 1.05 },
      { label: 'Royal Navy (Size L)', unitSuffix: 'Formal • Size L', priceFactor: 1.1 },
      { label: 'Pastel Lavender (Size M)', unitSuffix: 'Casual • Size M', priceFactor: 1.0 },
      { label: 'Crimson Gold Zari (Free)', unitSuffix: '5.5m Festive', priceFactor: 1.15 },
      { label: 'Ivory Pearl Floral (Size S)', unitSuffix: 'Party • Size S', priceFactor: 1.08 },
      { label: 'Midnight Black (Size XL)', unitSuffix: 'Evening • XL', priceFactor: 1.12 },
      { label: 'Teal Cotton Daily (Size M)', unitSuffix: 'Informal • M', priceFactor: 0.92 },
      { label: 'Mustard Festive Print (Size L)', unitSuffix: 'Ethnic • L', priceFactor: 1.0 },
    ],
  },
  'mens-boys-fashion': {
    brands: ['Louis Philippe', 'Van Heusen', 'Peter England', 'Allen Solly', "Levi's", 'U.S. Polo Assn.', 'HRX', 'Roadster'],
    editions: [
      { label: 'Jet Black Slim Fit (Size M)', unitSuffix: 'Formal • M', priceFactor: 1.05 },
      { label: 'Sky Blue Cotton (Size L)', unitSuffix: 'Informal • L', priceFactor: 0.96 },
      { label: 'Charcoal Tailored (Size 40)', unitSuffix: 'Suit • 40', priceFactor: 1.15 },
      { label: 'Olive Utility Fit (Size 32)', unitSuffix: 'Pant • 32', priceFactor: 1.0 },
      { label: 'Indigo Wash (Size 34)', unitSuffix: 'Jeans • 34', priceFactor: 1.02 },
      { label: 'Crisp Ivory Linen (Size M)', unitSuffix: 'Casual • M', priceFactor: 0.98 },
      { label: 'Burgundy Festive Cut (Size L)', unitSuffix: 'Ethnic • L', priceFactor: 1.08 },
      { label: 'Sand Beige Chino (Size 30)', unitSuffix: 'Chino • 30', priceFactor: 0.95 },
      { label: 'Heather Grey Fleece (Size XL)', unitSuffix: 'Hoodie • XL', priceFactor: 1.04 },
    ],
  },
  'shoes-footwear': {
    brands: ['Nike Air', 'Adidas Run', 'Puma Velocity', 'Bata Red Label', 'Woodland', 'Campus', 'Red Tape', 'Crocs'],
    editions: [
      { label: 'Cloud White (UK 7)', unitSuffix: 'UK 7', priceFactor: 0.95 },
      { label: 'Carbon Black (UK 8)', unitSuffix: 'UK 8', priceFactor: 1.0 },
      { label: 'Cobalt Blue (UK 9)', unitSuffix: 'UK 9', priceFactor: 1.05 },
      { label: 'Tan Leather Finish (UK 10)', unitSuffix: 'UK 10 • Formal', priceFactor: 1.12 },
      { label: 'Crimson Sport (UK 8)', unitSuffix: 'UK 8 • Sports', priceFactor: 1.04 },
      { label: 'Rose Gold Strap (UK 6)', unitSuffix: 'UK 6 • Party', priceFactor: 0.98 },
      { label: 'Olive Trail Grip (UK 9)', unitSuffix: 'UK 9 • Outdoor', priceFactor: 1.15 },
      { label: 'Sand Suede Comfort (UK 8)', unitSuffix: 'UK 8 • Slip-On', priceFactor: 1.02 },
      { label: 'Neon Volt Cushion (UK 10)', unitSuffix: 'UK 10 • Run', priceFactor: 1.08 },
    ],
  },
  electronics: {
    brands: ['boAt', 'Noise', 'Sony', 'JBL', 'Portronics', 'Logitech', 'Xiaomi Mi', 'SanDisk', 'OnePlus', 'Anker'],
    editions: [
      { label: 'Matte Black Edition', priceFactor: 1.0 },
      { label: 'Pro Max 2026 Gen', priceFactor: 1.2 },
      { label: 'Midnight Blue Metallic', priceFactor: 1.05 },
      { label: 'Ultra Fast PD Edition', priceFactor: 1.12 },
      { label: 'Compact Travel Kit', priceFactor: 0.92 },
      { label: 'Studio Bass Boost', priceFactor: 1.15 },
      { label: 'Silver Aluminum Alloy', priceFactor: 1.08 },
      { label: 'Extended Battery Plus', priceFactor: 1.18 },
    ],
  },
  'facewash-skincare': {
    brands: ['Cetaphil', 'Minimalist', 'Garnier Men', 'Mamaearth', 'Simple', 'Plum', 'The Derma Co', 'Nivea'],
    editions: [
      { label: 'Oil Control 100ml', unitSuffix: '100 ml', priceFactor: 1.0 },
      { label: 'Vitamin C Glow 150ml', unitSuffix: '150 ml', priceFactor: 1.15 },
      { label: 'Acne Clear 2% Salicylic', unitSuffix: '100 ml', priceFactor: 1.2 },
      { label: 'Aloe Hydration Gel', unitSuffix: '150 ml', priceFactor: 0.95 },
      { label: 'Activated Charcoal Deep Clean', unitSuffix: '100 g', priceFactor: 1.05 },
      { label: 'Niacinamide + Rice Water', unitSuffix: '100 ml', priceFactor: 1.18 },
      { label: 'Twin Value Duo Pack', unitSuffix: '2 x 100ml', priceFactor: 1.75 },
      { label: 'Travel Pocket Tube', unitSuffix: '50 ml', priceFactor: 0.6 },
      { label: 'Sensitive Fragrance-Free', unitSuffix: '125 ml', priceFactor: 1.12 },
    ],
  },
  'makeup-beauty': {
    brands: ['Lakme', 'Maybelline', 'Sugar Cosmetics', 'MAC Inspired', 'L’Oreal Paris', 'Swiss Beauty', 'Nykaa', 'Faces Canada'],
    editions: [
      { label: 'Ruby Velvet Matte', priceFactor: 1.0 },
      { label: 'Nude Caramel Shade', priceFactor: 0.98 },
      { label: 'Rosewood Satin', priceFactor: 1.05 },
      { label: 'Jet Black Waterproof', priceFactor: 1.08 },
      { label: 'Soft Peach Glow', priceFactor: 1.02 },
      { label: 'Berry Crush 16H Stay', priceFactor: 1.12 },
      { label: 'Golden Shimmer Pro', priceFactor: 1.18 },
      { label: 'Warm Honey Medium', priceFactor: 1.0 },
      { label: 'Party Glam Kit Edition', priceFactor: 1.35 },
    ],
  },
  'scent-perfumes': {
    brands: ['Fogg', 'Bella Vita', 'Villain', 'Engage', 'Skinn by Titan', 'Wild Stone', 'Yardley London', 'Denver'],
    editions: [
      { label: 'EDP Intense 100ml', unitSuffix: '100 ml EDP', priceFactor: 1.0 },
      { label: 'Royal Oud & Amber', unitSuffix: '100 ml EDP', priceFactor: 1.25 },
      { label: 'Ocean Fresh Aqua Deo', unitSuffix: '150 ml Spray', priceFactor: 0.72 },
      { label: 'Floral Rose & Vanilla Mist', unitSuffix: '135 ml Mist', priceFactor: 0.85 },
      { label: 'Pocket Travel Atomizer', unitSuffix: '20 ml Pocket', priceFactor: 0.55 },
      { label: 'Musk & Cedarwood Night', unitSuffix: '100 ml EDP', priceFactor: 1.18 },
      { label: 'Citrus Bergamot Day Wear', unitSuffix: '100 ml EDT', priceFactor: 1.05 },
      { label: 'Luxury 2-Bottle Gift Box', unitSuffix: '2 x 50ml Set', priceFactor: 1.55 },
      { label: 'No-Gas Body Perfume', unitSuffix: '120 ml Spray', priceFactor: 0.8 },
    ],
  },
};

export function expandCatalogPerCategory(
  baseProducts: BaseCatalogProduct[],
  targetPerCategory = 100
): BaseCatalogProduct[] {
  const result: BaseCatalogProduct[] = [...baseProducts];
  const byCategory = new Map<string, BaseCatalogProduct[]>();

  for (const prod of baseProducts) {
    const arr = byCategory.get(prod.categorySlug) || [];
    arr.push(prod);
    byCategory.set(prod.categorySlug, arr);
  }

  for (const [slug, bases] of byCategory.entries()) {
    const tmpl = CATEGORY_TEMPLATES[slug];
    if (!tmpl || bases.length >= targetPerCategory) continue;

    let count = bases.length;
    let comboIdx = 0;

    while (count < targetPerCategory) {
      const base = bases[comboIdx % bases.length];
      const brand = tmpl.brands[Math.floor(comboIdx / bases.length) % tmpl.brands.length];
      const edition = tmpl.editions[comboIdx % tmpl.editions.length];
      comboIdx++;

      const serial = count + 1;
      const variantId = `${base.id}-s${serial}`;
      const price = Math.max(15, Math.round(base.price * edition.priceFactor));
      const originalPrice = Math.max(
        price,
        Math.round(Math.max(base.originalPrice, base.price * 1.15) * edition.priceFactor)
      );
      const pct =
        originalPrice > price ? Math.round(((originalPrice - price) / originalPrice) * 100) : 0;

      result.push({
        id: variantId,
        name: `${brand} ${base.name} — ${edition.label}`,
        description: `${base.description} (${brand} ${edition.label}).`,
        price,
        originalPrice,
        discount: pct > 0 ? `${pct}% OFF` : base.discount,
        unit: edition.unitSuffix || base.unit,
        categorySlug: slug,
        imageUrl: base.imageUrl,
        stock: 100 + ((serial * 7) % 60),
        deliveryTimeMinutes: base.deliveryTimeMinutes,
        isFastSelling: serial <= bases.length + 2,
      });

      count++;
    }
  }

  return result;
}
