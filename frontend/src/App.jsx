import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { Activity, TrendingUp } from 'lucide-react';
import ShortlistedStocks from './components/ShortlistedStocks';

const API_URL = '/api';

function App() {
  const [shortlisted, setShortlisted] = useState([]);
  const [status, setStatus] = useState('Checking...');

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [shortlistedRes, statusRes] = await Promise.all([
          axios.get(`${API_URL}/shortlisted`),
          axios.get(`${API_URL}/status`)
        ]);
        
        setShortlisted(shortlistedRes.data);
        setStatus(statusRes.data.status === 'running' ? 'System Active' : 'Offline');
      } catch (error) {
        console.error('Error fetching data:', error);
        setStatus('Offline');
      }
    };

    fetchData();
    const interval = setInterval(fetchData, 60000); // refresh every minute
    return () => clearInterval(interval);
  }, []);

  const trigger10PM = async () => {
    try {
      await axios.post(`${API_URL}/trigger-10pm`);
      alert('10 PM Job Triggered! Check backend logs.');
    } catch (error) {
      console.error(error);
      alert('Error triggering 10 PM job');
    }
  };

  return (
    <div className="container">
      <header>
        <div>
          <h1>AlgoBot Pro</h1>
          <p style={{ color: 'var(--text-secondary)', marginTop: '0.5rem' }}>Automated Midcap Trading System</p>
        </div>
        <div className="status-badge" style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          <button onClick={trigger10PM} style={{ padding: '0.25rem 0.5rem', cursor: 'pointer', borderRadius: '4px', border: '1px solid #ccc' }}>Trigger 10 PM</button>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <div className="dot" style={{ backgroundColor: status === 'System Active' ? 'var(--success)' : 'var(--danger)' }}></div>
            {status}
          </div>
        </div>
      </header>

      <main className="grid">
        <section className="card">
          <div className="card-header">
            <TrendingUp size={24} />
            <h2>Shortlisted Today (Top 5)</h2>
          </div>
          <ShortlistedStocks stocks={shortlisted} />
        </section>
      </main>
    </div>
  );
}

export default App;
