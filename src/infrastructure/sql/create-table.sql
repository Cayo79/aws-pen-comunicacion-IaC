CREATE TABLE batch_control(

 id uuid primary key,

 file_name varchar(255),

 status varchar(30),

 records integer,

 created_at timestamp,

 processed_at timestamp
);
