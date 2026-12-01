CREATE TABLE customers (
  id              serial PRIMARY KEY,
  name            varchar(100) NOT NULL,
  email           varchar(150) UNIQUE,
  document_number varchar(20),
  phone           varchar(30),
  active          boolean NOT NULL DEFAULT true,
  created_at      timestamp NOT NULL DEFAULT now(),
  updated_at      timestamp NOT NULL DEFAULT now()
);

CREATE TABLE products (
  id          serial PRIMARY KEY,
  sku         varchar(50) UNIQUE,
  description varchar(200) NOT NULL,
  price       numeric(12,2) NOT NULL DEFAULT 0,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamp NOT NULL DEFAULT now(),
  updated_at  timestamp NOT NULL DEFAULT now()
);

CREATE TABLE orders (
  id          serial PRIMARY KEY,
  customer_id integer NOT NULL REFERENCES customers(id),
  product_id  integer NOT NULL REFERENCES products(id),
  quantity    integer NOT NULL DEFAULT 1,
  amount      numeric(12,2) NOT NULL,
  currency    varchar(3) NOT NULL DEFAULT 'CLP',
  status      varchar(30) NOT NULL,
  created_at  timestamp NOT NULL DEFAULT now(),
  updated_at  timestamp NOT NULL DEFAULT now()
);

CREATE TABLE batch_control (
  id           uuid PRIMARY KEY,
  file_name    varchar(255),
  status       varchar(30),
  records      integer,
  created_at   timestamp,
  processed_at timestamp
);

INSERT INTO customers(name, email, document_number, phone) VALUES
  ('Ana Pérez',  'ana@example.com',   '11.111.111-1', '+56911111111'),
  ('Luis Soto',  'luis@example.com',  '22.222.222-2', '+56922222222'),
  ('Carla Díaz', 'carla@example.com', '33.333.333-3', '+56933333333');
INSERT INTO products(sku, description, price) VALUES
  ('NB-001', 'Notebook', 899990.50),
  ('MN-001', 'Monitor',  149990.00),
  ('TC-001', 'Teclado',   24990.99);
INSERT INTO orders(customer_id, product_id, quantity, amount, status) VALUES
  (1, 1, 1, 899990.50, 'CREATED'),
  (2, 2, 1, 149990.00, 'CREATED'),
  (3, 3, 1,  24990.99, 'CREATED'),
  (1, 3, 1,  24990.99, 'PROCESSED');
