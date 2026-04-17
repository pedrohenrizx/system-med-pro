const express = require('express');
const session = require('express-session');
const bcrypt = require('bcrypt');
const path = require('path');
const cors = require('cors');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, '../public')));

app.use(session({
    secret: process.env.SESSION_SECRET || 'fallback_development_secret',
    resave: false,
    saveUninitialized: false,
    cookie: { secure: false } // Set to true if using https
}));

// --- Authentication Routes ---

// Register
app.post('/api/register', async (req, res) => {
    const { name, email, password } = req.body;

    if (!name || !email || !password) {
        return res.status(400).json({ error: 'Name, email and password are required.' });
    }

    try {
        const hashedPassword = await bcrypt.hash(password, 10);
        db.run('INSERT INTO users (name, email, password) VALUES (?, ?, ?)', [name, email, hashedPassword], function(err) {
            if (err) {
                if (err.message.includes('UNIQUE constraint failed')) {
                    return res.status(409).json({ error: 'Email already exists.' });
                }
                return res.status(500).json({ error: 'Database error during registration.' });
            }
            res.status(201).json({ message: 'User registered successfully', userId: this.lastID });
        });
    } catch (error) {
        res.status(500).json({ error: 'Server error during registration.' });
    }
});

// Login
app.post('/api/login', (req, res) => {
    const { email, password } = req.body;

    if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required.' });
    }

    db.get('SELECT * FROM users WHERE email = ?', [email], async (err, user) => {
        if (err) {
            return res.status(500).json({ error: 'Database error during login.' });
        }
        if (!user) {
            return res.status(401).json({ error: 'Invalid credentials.' });
        }

        const match = await bcrypt.compare(password, user.password);
        if (match) {
            req.session.userId = user.id;
            req.session.userName = user.name;
            res.json({ message: 'Login successful', user: { id: user.id, name: user.name, email: user.email } });
        } else {
            res.status(401).json({ error: 'Invalid credentials.' });
        }
    });
});

// Logout
app.post('/api/logout', (req, res) => {
    req.session.destroy(err => {
        if (err) {
            return res.status(500).json({ error: 'Could not log out.' });
        }
        res.clearCookie('connect.sid');
        res.json({ message: 'Logout successful' });
    });
});

// Get current user (Me)
app.get('/api/me', (req, res) => {
    if (req.session.userId) {
        db.get('SELECT id, name, email, profile_data FROM users WHERE id = ?', [req.session.userId], (err, user) => {
            if (err || !user) {
                return res.status(404).json({ error: 'User not found' });
            }
            res.json({ user });
        });
    } else {
        res.status(401).json({ error: 'Not authenticated' });
    }
});

// Middleware to check authentication
const requireAuth = (req, res, next) => {
    if (!req.session.userId) {
        return res.status(401).json({ error: 'Not authenticated' });
    }
    next();
};

// Update current user
app.put('/api/me', requireAuth, (req, res) => {
    const { name, email } = req.body;
    if (!name || !email) {
        return res.status(400).json({ error: 'Name and email are required' });
    }

    db.run(
        'UPDATE users SET name = ?, email = ? WHERE id = ?',
        [name, email, req.session.userId],
        function(err) {
            if (err) {
                if (err.message.includes('UNIQUE constraint failed')) {
                    return res.status(409).json({ error: 'Email already exists.' });
                }
                return res.status(500).json({ error: 'Database error updating user' });
            }
            req.session.userName = name;
            res.json({ message: 'Profile updated successfully' });
        }
    );
});

// Delete current user account
app.delete('/api/me', requireAuth, (req, res) => {
    // Delete doses, then medications, then user
    db.run('DELETE FROM doses WHERE user_id = ?', [req.session.userId], (err) => {
        if(err) return res.status(500).json({ error: 'Error deleting doses' });

        db.run('DELETE FROM medications WHERE user_id = ?', [req.session.userId], (err) => {
            if(err) return res.status(500).json({ error: 'Error deleting medications' });

            db.run('DELETE FROM users WHERE id = ?', [req.session.userId], (err) => {
                if(err) return res.status(500).json({ error: 'Error deleting user' });

                req.session.destroy();
                res.json({ message: 'Account deleted successfully' });
            });
        });
    });
});

// --- Medication Routes ---

// Get all medications for user
app.get('/api/medications', requireAuth, (req, res) => {
    db.all('SELECT * FROM medications WHERE user_id = ?', [req.session.userId], (err, rows) => {
        if (err) {
            return res.status(500).json({ error: 'Database error' });
        }
        res.json({ medications: rows });
    });
});

// Helper function to calculate doses based on frequency
function generateDoses(medicationId, userId, frequency, startDate, endDate) {
    const doses = [];
    const start = startDate ? new Date(startDate) : new Date();
    // Default to 30 days if no end date
    const end = endDate ? new Date(endDate) : new Date(start.getTime() + 30 * 24 * 60 * 60 * 1000);

    // Set time to 8:00 AM for simplicity
    start.setHours(8, 0, 0, 0);

    let current = new Date(start);
    while (current <= end) {
        if (frequency === 'Daily') {
            doses.push(new Date(current));
            current.setDate(current.getDate() + 1);
        } else if (frequency === 'Twice Daily') {
            doses.push(new Date(current)); // 8 AM
            let eveningDose = new Date(current);
            eveningDose.setHours(20, 0, 0, 0); // 8 PM
            doses.push(eveningDose);
            current.setDate(current.getDate() + 1);
        } else if (frequency === 'Weekly') {
            doses.push(new Date(current));
            current.setDate(current.getDate() + 7);
        } else if (frequency === 'As Needed') {
            // For 'As Needed', maybe just schedule one as a placeholder or don't schedule ahead
            // We'll generate one for the start date as a placeholder
            doses.push(new Date(current));
            break;
        } else {
            // Fallback daily
            doses.push(new Date(current));
            current.setDate(current.getDate() + 1);
        }
    }

    doses.forEach(doseTime => {
        db.run(
            'INSERT INTO doses (medication_id, user_id, scheduled_time) VALUES (?, ?, ?)',
            [medicationId, userId, doseTime.toISOString()]
        );
    });
}

// Delete a medication
app.delete('/api/medications/:id', requireAuth, (req, res) => {
    db.run(
        'DELETE FROM doses WHERE medication_id = ? AND user_id = ?',
        [req.params.id, req.session.userId],
        function(err) {
            if (err) {
                return res.status(500).json({ error: 'Database error deleting doses' });
            }
            db.run(
                'DELETE FROM medications WHERE id = ? AND user_id = ?',
                [req.params.id, req.session.userId],
                function(err) {
                    if (err) {
                        return res.status(500).json({ error: 'Database error deleting medication' });
                    }
                    if (this.changes === 0) {
                        return res.status(404).json({ error: 'Medication not found or not authorized' });
                    }
                    res.json({ message: 'Medication deleted successfully' });
                }
            );
        }
    );
});

// Edit a medication
app.put('/api/medications/:id', requireAuth, (req, res) => {
    const { name, dosage, frequency, start_date, end_date, color, instructions } = req.body;

    if (!name || !dosage || !frequency) {
        return res.status(400).json({ error: 'Name, dosage, and frequency are required' });
    }

    db.run(
        'UPDATE medications SET name = ?, dosage = ?, frequency = ?, start_date = ?, end_date = ?, color = ?, instructions = ? WHERE id = ? AND user_id = ?',
        [name, dosage, frequency, start_date, end_date, color, instructions, req.params.id, req.session.userId],
        function(err) {
            if (err) {
                return res.status(500).json({ error: 'Database error updating medication' });
            }
            if (this.changes === 0) {
                return res.status(404).json({ error: 'Medication not found or not authorized' });
            }
            res.json({ message: 'Medication updated successfully' });
        }
    );
});

// Add a medication
app.post('/api/medications', requireAuth, (req, res) => {
    const { name, dosage, frequency, start_date, end_date, color, instructions } = req.body;

    if (!name || !dosage || !frequency) {
        return res.status(400).json({ error: 'Name, dosage, and frequency are required' });
    }

    db.run(
        'INSERT INTO medications (user_id, name, dosage, frequency, start_date, end_date, color, instructions) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [req.session.userId, name, dosage, frequency, start_date, end_date, color, instructions],
        function(err) {
            if (err) {
                return res.status(500).json({ error: 'Database error' });
            }
            const medicationId = this.lastID;

            // Automatically generate doses based on frequency
            generateDoses(medicationId, req.session.userId, frequency, start_date, end_date);

            res.status(201).json({ message: 'Medication added successfully', medicationId });
        }
    );
});

// --- Dose Routes ---

// Get all doses for user
app.get('/api/doses', requireAuth, (req, res) => {
    db.all(`
        SELECT d.*, m.name as medication_name, m.color as medication_color, m.dosage
        FROM doses d
        JOIN medications m ON d.medication_id = m.id
        WHERE d.user_id = ?
    `, [req.session.userId], (err, rows) => {
        if (err) {
            return res.status(500).json({ error: 'Database error' });
        }
        res.json({ doses: rows });
    });
});

// Add a dose (usually generated, but we can add manually for simplicity)
app.post('/api/doses', requireAuth, (req, res) => {
    const { medication_id, scheduled_time } = req.body;

    if (!medication_id || !scheduled_time) {
        return res.status(400).json({ error: 'Medication ID and scheduled time are required' });
    }

    db.run(
        'INSERT INTO doses (medication_id, user_id, scheduled_time) VALUES (?, ?, ?)',
        [medication_id, req.session.userId, scheduled_time],
        function(err) {
            if (err) {
                return res.status(500).json({ error: 'Database error' });
            }
            res.status(201).json({ message: 'Dose added successfully', doseId: this.lastID });
        }
    );
});

// Revert dose to pending
app.put('/api/doses/:id/revert', requireAuth, (req, res) => {
    db.run(
        'UPDATE doses SET status = ?, taken_time = NULL WHERE id = ? AND user_id = ?',
        ['pending', req.params.id, req.session.userId],
        function(err) {
            if (err) {
                return res.status(500).json({ error: 'Database error' });
            }
            if (this.changes === 0) {
                 return res.status(404).json({ error: 'Dose not found or not authorized' });
            }
            res.json({ message: 'Dose reverted to pending' });
        }
    );
});

// Bulk take all pending doses for today
app.post('/api/doses/bulk-take', requireAuth, (req, res) => {
    const today = new Date().toISOString().split('T')[0];
    const takenTime = new Date().toISOString();

    db.run(
        'UPDATE doses SET status = ?, taken_time = ? WHERE user_id = ? AND status = ? AND date(scheduled_time) = ?',
        ['taken', takenTime, req.session.userId, 'pending', today],
        function(err) {
            if (err) {
                return res.status(500).json({ error: 'Database error' });
            }
            res.json({ message: `Successfully marked ${this.changes} doses as taken` });
        }
    );
});

// Mark dose as taken/missed
app.put('/api/doses/:id/status', requireAuth, (req, res) => {
    const { status } = req.body;
    const taken_time = status === 'taken' ? new Date().toISOString() : null;

    if (!['taken', 'missed', 'pending'].includes(status)) {
        return res.status(400).json({ error: 'Invalid status' });
    }

    db.run(
        'UPDATE doses SET status = ?, taken_time = ? WHERE id = ? AND user_id = ?',
        [status, taken_time, req.params.id, req.session.userId],
        function(err) {
            if (err) {
                return res.status(500).json({ error: 'Database error' });
            }
            if (this.changes === 0) {
                 return res.status(404).json({ error: 'Dose not found or not authorized' });
            }
            res.json({ message: 'Dose status updated' });
        }
    );
});

app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
});

module.exports = app;
