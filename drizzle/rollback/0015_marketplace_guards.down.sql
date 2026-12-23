DROP TRIGGER IF EXISTS tl_product_reviews_guard ON product_reviews;
DROP TRIGGER IF EXISTS tl_product_orders_guard ON product_orders;
DROP TRIGGER IF EXISTS tl_products_guard ON products;
DROP FUNCTION IF EXISTS tl_guard_product_review(), tl_guard_product_order(), tl_guard_product(), tl_seller_open(uuid);
