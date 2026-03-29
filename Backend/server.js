const express = require('express');
const mysql = require('mysql2');
const cors = require('cors');
const bodyParser = require('body-parser');
const multer = require('multer');
const path = require('path');

const app = express();
const PORT = 3000;

// Middleware
app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// MySQL Database Connection
const db = mysql.createConnection({
    host: 'localhost',
    user: 'root',        // Change this to your MySQL username
    password: 'admin',   // Change this to your MySQL password
    database: 'UrbanBarrels'
});

// Connect to database
db.connect((err) => {
    if (err) {
        console.error('Error connecting to database:', err);
        return;
    }
    console.log('Connected to MySQL database: UrbanBarrels');

    // Self-healing: Ensure products table has stock_quantity column
    const checkColumnsQuery = "SHOW COLUMNS FROM products LIKE 'stock_quantity'";
    db.query(checkColumnsQuery, (err, results) => {
        if (!err && results.length === 0) {
            console.log('Adding missing stock_quantity column to products table...');
            const addColumnQuery = "ALTER TABLE products ADD COLUMN stock_quantity INT DEFAULT 0 AFTER price";
            db.query(addColumnQuery, (err) => {
                if (err) console.error('Error adding stock_quantity column:', err);
                else console.log('Successfully added stock_quantity column.');
            });
        }
    });

    // Self-healing: Ensure orders table has payment_method column
    const checkPaymentMethodQuery = "SHOW COLUMNS FROM orders LIKE 'payment_method'";
    db.query(checkPaymentMethodQuery, (err, results) => {
        if (!err && results.length === 0) {
            console.log('Adding missing payment_method column to orders table...');
            const addColQuery = "ALTER TABLE orders ADD COLUMN payment_method VARCHAR(50) DEFAULT 'cod' AFTER contact_number";
            db.query(addColQuery, (err) => {
                if (err) console.error('Error adding payment_method column:', err);
                else console.log('Successfully added payment_method column.');
            });
        }
    });
});

// ============ FILE UPLOAD CONFIGURATION ============

// Configure multer for image uploads
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, path.join(__dirname, '../assets/images/'));
    },
    filename: function (req, file, cb) {
        // Generate unique filename: timestamp + original extension
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, uniqueSuffix + path.extname(file.originalname));
    }
});

const upload = multer({
    storage: storage,
    limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit
    fileFilter: function (req, file, cb) {
        // Accept only image files
        const allowedTypes = /jpeg|jpg|png|gif|webp|jfif/;
        const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
        const mimetype = allowedTypes.test(file.mimetype);
        
        if (mimetype && extname) {
            return cb(null, true);
        } else {
            cb(new Error('Only image files are allowed!'));
        }
    }
});

// Image upload endpoint
app.post('/api/upload', upload.single('image'), (req, res) => {
    if (!req.file) {
        return res.status(400).json({
            success: false,
            message: 'No file uploaded'
        });
    }
    
    res.json({
        success: true,
        message: 'File uploaded successfully',
        filename: req.file.filename
    });
});


// Login API endpoint
app.post('/api/login', (req, res) => {
    const { email, password } = req.body;

    // Validate input
    if (!email || !password) {
        return res.status(400).json({ 
            success: false, 
            message: 'Please provide both email and password' 
        });
    }

    // Query database for user with matching email
    const query = 'SELECT user_id, name, email, role FROM users WHERE email = ? AND password = ?';
    
    db.query(query, [email, password], (err, results) => {
        if (err) {
            console.error('Database error:', err);
            return res.status(500).json({ 
                success: false, 
                message: 'Server error occurred' 
            });
        }

        // Check if user found
        if (results.length === 0) {
            return res.status(401).json({ 
                success: false, 
                message: 'Invalid email or password' 
            });
        }

        // User authenticated successfully
        const user = results[0];
        res.json({ 
            success: true, 
            message: 'Login successful',
            user: {
                id: user.user_id,
                name: user.name,
                email: user.email,
                role: user.role
            }
        });
    });
});

// Registration API endpoint (for customers)
app.post('/api/register', (req, res) => {
    const { name, email, password, dob } = req.body;

    // Validate input
    if (!name || !email || !password || !dob) {
        return res.status(400).json({ 
            success: false, 
            message: 'Please provide name, email, password, and date of birth' 
        });
    }

    // Check if email already exists
    const checkQuery = 'SELECT email FROM users WHERE email = ?';
    db.query(checkQuery, [email], (err, results) => {
        if (err) {
            console.error('Database error:', err);
            return res.status(500).json({ 
                success: false, 
                message: 'Server error occurred' 
            });
        }

        if (results.length > 0) {
            return res.status(409).json({ 
                success: false, 
                message: 'Email already registered' 
            });
        }

        // Insert new user
        const insertQuery = 'INSERT INTO users (name, email, password, date_of_birth, role) VALUES (?, ?, ?, ?, ?)';
        db.query(insertQuery, [name, email, password, dob, 'customer'], (err, result) => {
            if (err) {
                console.error('Database error:', err);
                return res.status(500).json({ 
                    success: false, 
                    message: 'Failed to register user' 
                });
            }

            res.status(201).json({ 
                success: true, 
                message: 'Registration successful',
                user: {
                    id: result.insertId,
                    name: name,
                    email: email,
                    role: 'customer'
                }
            });
        });
    });
});

// ============ PRODUCT MANAGEMENT API ENDPOINTS ============

// GET all products
app.get('/api/products', (req, res) => {
    const query = 'SELECT * FROM products ORDER BY created_at DESC';
    
    db.query(query, (err, results) => {
        if (err) {
            console.error('Database error:', err);
            return res.status(500).json({ 
                success: false, 
                message: 'Failed to fetch products' 
            });
        }
        
        res.json({ 
            success: true, 
            products: results 
        });
    });
});

// POST - Create new product
app.post('/api/products', (req, res) => {
    const { product_name, description, category, price, stock_quantity, image_url } = req.body;
    
    // Validate required fields
    if (!product_name || !price) {
        return res.status(400).json({ 
            success: false, 
            message: 'Product name and price are required' 
        });
    }
    
    const query = `INSERT INTO products 
        (product_name, description, category, price, stock_quantity, image_url) 
        VALUES (?, ?, ?, ?, ?, ?)`;
    
    db.query(query, [
        product_name, 
        description || null, 
        category || null, 
        price, 
        stock_quantity || 0, 
        image_url || null
    ], (err, result) => {
        if (err) {
            console.error('Database error:', err);
            return res.status(500).json({ 
                success: false, 
                message: 'Failed to create product' 
            });
        }
        
        res.status(201).json({ 
            success: true, 
            message: 'Product created successfully',
            product_id: result.insertId
        });
    });
});

// PUT - Update existing product
app.put('/api/products/:id', (req, res) => {
    const productId = req.params.id;
    const { product_name, description, category, price, stock_quantity, image_url, is_active } = req.body;
    
    // Validate required fields
    if (!product_name || !price) {
        return res.status(400).json({ 
            success: false, 
            message: 'Product name and price are required' 
        });
    }
    
    const query = `UPDATE products 
        SET product_name = ?, description = ?, category = ?, price = ?, 
            stock_quantity = ?, image_url = ?, is_active = ?
        WHERE product_id = ?`;
    
    db.query(query, [
        product_name, 
        description || null, 
        category || null, 
        price, 
        stock_quantity || 0, 
        image_url || null,
        is_active !== undefined ? is_active : true,
        productId
    ], (err, result) => {
        if (err) {
            console.error('Database error:', err);
            return res.status(500).json({ 
                success: false, 
                message: 'Failed to update product' 
            });
        }
        
        if (result.affectedRows === 0) {
            return res.status(404).json({ 
                success: false, 
                message: 'Product not found' 
            });
        }
        
        res.json({ 
            success: true, 
            message: 'Product updated successfully' 
        });
    });
});

// DELETE - Remove product (hard delete)
app.delete('/api/products/:id', (req, res) => {
    const productId = req.params.id;
    
    // Hard delete - permanently remove from database
    const query = 'DELETE FROM products WHERE product_id = ?';
    
    db.query(query, [productId], (err, result) => {
        if (err) {
            console.error('Database error:', err);
            return res.status(500).json({ 
                success: false, 
                message: 'Failed to delete product' 
            });
        }
        
        if (result.affectedRows === 0) {
            return res.status(404).json({ 
                success: false, 
                message: 'Product not found' 
            });
        }
        
        res.json({ 
            success: true, 
            message: 'Product deleted successfully' 
        });
    });
});

// ============ ORDER API ENDPOINTS ============

// POST - Place a new order
app.post('/api/orders', (req, res) => {
    const { firstName, lastName, email, address, city, phone, paymentMethod, items, totalAmount } = req.body;

    // Basic validation
    if (!firstName || !lastName || !email || !address || !city || !phone || !items || !items.length || !totalAmount) {
        return res.status(400).json({
            success: false,
            message: 'Missing required order fields'
        });
    }

    const shippingAddress = `${address}, ${city}`;
    const userId = req.body.userId || null; // optional, if user is logged in

    // Step 1: Insert into orders table
    const orderQuery = `INSERT INTO orders (user_id, total_amount, status, shipping_address, contact_number)
                        VALUES (?, ?, 'pending', ?, ?)`;

    db.query(orderQuery, [userId, totalAmount, shippingAddress, phone], (err, orderResult) => {
        if (err) {
            console.error('Error creating order:', err);
            return res.status(500).json({ success: false, message: 'Failed to place order' });
        }

        const orderId = orderResult.insertId;

        // Step 2: Insert each item into order_items table
        const itemValues = items.map(item => [orderId, item.productId || null, item.quantity, item.price]);
        const itemsQuery = `INSERT INTO order_items (order_id, product_id, quantity, price_at_time) VALUES ?`;

        db.query(itemsQuery, [itemValues], (err) => {
            if (err) {
                console.error('Error inserting order items:', err);
                return res.status(500).json({ success: false, message: 'Order created but failed to save items' });
            }

            res.status(201).json({
                success: true,
                message: 'Order placed successfully',
                orderId: orderId
            });
        });
    });
});

// GET - Fetch all orders (admin use)
app.get('/api/orders', (req, res) => {
    const query = `
        SELECT o.order_id, o.total_amount, o.status, o.shipping_address, o.contact_number, o.created_at,
               u.name AS customer_name, u.email AS customer_email
        FROM orders o
        LEFT JOIN users u ON o.user_id = u.user_id
        ORDER BY o.created_at DESC
    `;
    db.query(query, (err, results) => {
        if (err) {
            console.error('Error fetching orders:', err);
            return res.status(500).json({ success: false, message: 'Failed to fetch orders' });
        }
        res.json({ success: true, orders: results });
    });
});

// PATCH - Update order status (admin use)
app.patch('/api/orders/:id/status', (req, res) => {
    const orderId = req.params.id;
    const { status } = req.body;

    const validStatuses = ['pending', 'processing', 'shipped', 'delivered', 'cancelled'];
    if (!status || !validStatuses.includes(status)) {
        return res.status(400).json({ success: false, message: 'Invalid status value' });
    }

    const query = 'UPDATE orders SET status = ? WHERE order_id = ?';
    db.query(query, [status, orderId], (err, result) => {
        if (err) {
            console.error('Error updating order status:', err);
            return res.status(500).json({ success: false, message: 'Failed to update order status' });
        }
        if (result.affectedRows === 0) {
            return res.status(404).json({ success: false, message: 'Order not found' });
        }
        res.json({ success: true, message: 'Order status updated' });
    });
});

// ============ ESEWA PAYMENT API ENDPOINTS ============
const crypto = require('crypto');

// eSewa Demo Credentials
const ESEWA_SECRET_KEY = '8gBm/:&EnhH.1/q';
const ESEWA_PRODUCT_CODE = 'EPAYTEST';
const ESEWA_GATEWAY_URL = 'https://rc-epay.esewa.com.np/api/epay/main/v2/form';
const ESEWA_STATUS_CHECK_URL = 'https://uat.esewa.com.np/api/epay/transaction/status/';

// Generate HMAC-SHA256 signature
function generateEsewaSignature(message, secret) {
    return crypto.createHmac('sha256', secret).update(message).digest('base64');
}

// POST - Initiate eSewa payment (generate signed form params)
app.post('/api/esewa/initiate', (req, res) => {
    const { totalAmount, orderId } = req.body;

    if (!totalAmount || !orderId) {
        return res.status(400).json({ success: false, message: 'totalAmount and orderId are required' });
    }

    const transactionUuid = `UB-${orderId}-${Date.now()}`;
    const amount = parseFloat(totalAmount).toFixed(2);
    const taxAmount = '0';
    const serviceCharge = '0';
    const deliveryCharge = '0';

    // Signature message format required by eSewa v2
    const message = `total_amount=${amount},transaction_uuid=${transactionUuid},product_code=${ESEWA_PRODUCT_CODE}`;
    const signature = generateEsewaSignature(message, ESEWA_SECRET_KEY);

    res.json({
        success: true,
        gatewayUrl: ESEWA_GATEWAY_URL,
        params: {
            amount: amount,
            tax_amount: taxAmount,
            total_amount: amount,
            transaction_uuid: transactionUuid,
            product_code: ESEWA_PRODUCT_CODE,
            product_service_charge: serviceCharge,
            product_delivery_charge: deliveryCharge,
            success_url: 'http://localhost:3000/esewa-success',
            failure_url: 'http://localhost:3000/esewa-failure',
            signed_field_names: 'total_amount,transaction_uuid,product_code',
            signature: signature
        }
    });
});

// GET - eSewa success redirect handler
app.get('/esewa-success', (req, res) => {
    // Redirect to frontend success page, passing encoded data along
    const encodedData = req.query.data || '';
    res.redirect(`http://127.0.0.1:5500/frontend/esewa-success.html?data=${encodedData}`);
});

// GET - eSewa failure redirect handler  
app.get('/esewa-failure', (req, res) => {
    res.redirect(`http://127.0.0.1:5500/frontend/checkout.html?payment=failed`);
});

// POST - Verify eSewa payment and save order
app.post('/api/esewa/verify-and-order', async (req, res) => {
    const { encodedData, orderData } = req.body;

    if (!encodedData) {
        return res.status(400).json({ success: false, message: 'Missing payment data' });
    }

    try {
        // Decode base64 response from eSewa
        const decoded = JSON.parse(Buffer.from(encodedData, 'base64').toString('utf-8'));

        // Verify signature
        const { transaction_uuid, total_amount, product_code, status, transaction_code, signed_field_names, signature } = decoded;

        if (status !== 'COMPLETE') {
            return res.status(400).json({ success: false, message: `Payment not completed. Status: ${status}` });
        }

        // Rebuild and verify signature
        const fields = signed_field_names.split(',');
        const message = fields.map(f => `${f}=${decoded[f]}`).join(',');
        const expectedSig = generateEsewaSignature(message, ESEWA_SECRET_KEY);

        if (expectedSig !== signature) {
            return res.status(400).json({ success: false, message: 'Signature mismatch. Payment verification failed.' });
        }

        // Save order to database if orderData is provided
        if (orderData) {
            const { firstName, lastName, email, address, city, phone, items, totalAmount, userId } = orderData;
            const shippingAddress = `${address}, ${city}`;

            const orderQuery = `INSERT INTO orders (user_id, total_amount, status, shipping_address, contact_number, payment_method)
                                VALUES (?, ?, 'processing', ?, ?, 'esewa')`;

            db.query(orderQuery, [userId || null, totalAmount, shippingAddress, phone], (err, orderResult) => {
                if (err) {
                    console.error('Error creating eSewa order:', err);
                    return res.status(500).json({ success: false, message: 'Payment verified but failed to save order' });
                }

                const orderId = orderResult.insertId;
                const itemValues = items.map(item => [orderId, item.productId || null, item.quantity, item.price]);
                const itemsQuery = `INSERT INTO order_items (order_id, product_id, quantity, price_at_time) VALUES ?`;

                db.query(itemsQuery, [itemValues], (err) => {
                    if (err) {
                        console.error('Error inserting eSewa order items:', err);
                        return res.status(500).json({ success: false, message: 'Order created but failed to save items' });
                    }

                    res.json({
                        success: true,
                        message: 'eSewa payment verified and order placed successfully',
                        orderId: orderId,
                        transactionCode: transaction_code
                    });
                });
            });
        } else {
            res.json({
                success: true,
                message: 'eSewa payment verified successfully',
                transactionCode: transaction_code
            });
        }
    } catch (err) {
        console.error('eSewa verification error:', err);
        res.status(500).json({ success: false, message: 'Failed to verify payment' });
    }
});

// Start server
app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
});
