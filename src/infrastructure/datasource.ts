import "reflect-metadata";
import { DataSource } from "typeorm";
import { Batch } from "../entities/Batch";
import { Customer } from "../entities/Customer";
import { Order } from "../entities/Order";
import { Product } from "../entities/Product";

export const AppDataSource = new DataSource({
 type: "postgres",
 host: process.env.DB_HOST,
 port: Number(process.env.DB_PORT ?? 5432),
 username: process.env.DB_USER,
 password: process.env.DB_PASSWORD,
 database: process.env.DB_NAME,
 // Clases importadas (no globs a dist/) para que funcione al empaquetar con esbuild
 entities: [Batch, Customer, Order, Product]
});
