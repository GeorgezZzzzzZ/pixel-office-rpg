"""
Pixel Office RPG - Backend Server
Flask backend providing agent status and server status APIs.
"""
from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS
from datetime import datetime, timezone
import json
import os
import subprocess

app = Flask(__name__, static_folder='../frontend', static_url_path='')
CORS(app)

# --- State files ---
STATE_DIR = os.path.dirname(os.path.abspath(__file__))
AGENT_STATE_FILE = os.path.join(STATE_DIR, 'agent-state.json')
SERVER_STATE_FILE = os.path.join(STATE_DIR, 'server-state.json')

# --- State → Room mapping ---
STATE_TO_ROOM = {
    'idle': 'lobby',
    'writing': 'lobby',
    'executing': 'lobby',
    'researching': 'lobby',
    'syncing': 'lobby',
    'error': 'lobby',
}

def read_json(path, default=None):
    if os.path.exists(path):
        with open(path, 'r') as f:
            return json.load(f)
    return default if default is not None else {}

def write_json(path, data):
    with open(path, 'w') as f:
        json.dump(data, f, indent=2, ensure_ascii=False)


# ─── Routes ───

@app.route('/')
def index():
    return send_from_directory(app.static_folder, 'index.html')

@app.route('/health')
def health():
    return jsonify({'status': 'ok', 'time': datetime.now(timezone.utc).isoformat()})


# --- Agent Status API ---

@app.route('/agents', methods=['GET'])
def get_agents():
    agents = read_json(AGENT_STATE_FILE, [])
    # inject room based on state
    for a in agents:
        a['room'] = STATE_TO_ROOM.get(a.get('state', 'idle'), 'lobby')
    return jsonify(agents)

@app.route('/agent-state', methods=['POST'])
def set_agent_state():
    """
    Set or update an agent's state.
    Body: { "id": "worker-1", "name": "Worker 1", "state": "writing", "detail": "..." }
    """
    data = request.get_json()
    if not data or 'id' not in data:
        return jsonify({'error': 'missing id'}), 400

    agents = read_json(AGENT_STATE_FILE, [])
    now = datetime.now(timezone.utc).isoformat()

    found = False
    for a in agents:
        if a['id'] == data['id']:
            a.update({
                'name': data.get('name', a.get('name', data['id'])),
                'state': data.get('state', 'idle'),
                'detail': data.get('detail', ''),
                'updated_at': now,
            })
            found = True
            break

    if not found:
        agents.append({
            'id': data['id'],
            'name': data.get('name', data['id']),
            'state': data.get('state', 'idle'),
            'detail': data.get('detail', ''),
            'updated_at': now,
        })

    write_json(AGENT_STATE_FILE, agents)
    return jsonify({'ok': True})


# --- Server Status API (for server room display) ---

@app.route('/server-status', methods=['GET'])
def get_server_status():
    """Return latest server/GPU status for the server room."""
    data = read_json(SERVER_STATE_FILE, {'servers': []})
    return jsonify(data)

@app.route('/server-status', methods=['POST'])
def set_server_status():
    """
    Push server/GPU status. Called by external monitoring script every 1s.
    Body: {
      "servers": [
        {
          "id": "srv-1",
          "name": "Srv-1",
          "gpu_model": "A5000",
          "gpus": [
            {"index": 0, "util": 95, "mem_used": 20480, "mem_total": 24576, "temp": 72, "process": "exp-003"},
            ...
          ],
          "status": "normal"   // normal | busy | error | offline
        },
        ...
      ]
    }
    """
    data = request.get_json()
    if not data or 'servers' not in data:
        return jsonify({'error': 'missing servers'}), 400

    data['updated_at'] = datetime.now(timezone.utc).isoformat()
    write_json(SERVER_STATE_FILE, data)
    return jsonify({'ok': True})


# --- Chat API (calls Claude Code CLI) ---

CHAT_HISTORY = []  # simple in-memory history for context

@app.route('/chat', methods=['POST'])
def chat():
    """
    Chat with the wise NPC via Claude Code CLI.
    Body: { "message": "你好" }
    Returns: { "reply": "..." }
    """
    data = request.get_json()
    user_msg = data.get('message', '') if data else ''

    CHAT_HISTORY.append(f"玩家: {user_msg}")
    history_text = '\n'.join(CHAT_HISTORY[-10:])  # keep last 10 turns

    system_prompt = (
        "你是一个像素RPG游戏里的NPC智者。你住在Agent Team HQ办公室里。"
        "你博学多识，说话简短有哲理，偶尔幽默，喜欢用编程和AI的比喻。"
        "用中文回答，每次回复控制在1-3句话。不要用markdown格式。"
        "不要重复之前说过的话。"
    )

    prompt = f"{system_prompt}\n\n对话历史:\n{history_text}\n\n请回复玩家最新的话，只输出你的回复内容，不要加任何前缀。"

    try:
        result = subprocess.run(
            ['claude', '-p', prompt, '--output-format', 'json'],
            capture_output=True, text=True, timeout=30
        )
        if result.returncode != 0:
            return jsonify({'reply': '（智者沉默了一会儿）...我需要休息一下。', 'error': result.stderr}), 200

        # Parse claude JSON output
        output = json.loads(result.stdout)
        reply = output.get('result', output.get('text', str(output)))

        CHAT_HISTORY.append(f"智者: {reply}")
        return jsonify({'reply': reply})

    except subprocess.TimeoutExpired:
        return jsonify({'reply': '（智者陷入了深深的思考...）'}), 200
    except Exception as e:
        return jsonify({'reply': f'（智者皱了皱眉）...{str(e)[:50]}'}), 200


if __name__ == '__main__':
    # Create default state files if missing
    if not os.path.exists(AGENT_STATE_FILE):
        write_json(AGENT_STATE_FILE, [
            {'id': 'commander', 'name': '指挥官', 'state': 'idle', 'detail': '待命中', 'updated_at': ''},
            {'id': 'worker-1', 'name': '编码员-1', 'state': 'writing', 'detail': '训练 exp-003', 'updated_at': ''},
            {'id': 'worker-2', 'name': '编码员-2', 'state': 'researching', 'detail': '查阅论文', 'updated_at': ''},
            {'id': 'watchdog', 'name': '监工', 'state': 'executing', 'detail': '巡检中', 'updated_at': ''},
            {'id': 'worker-3', 'name': '编码员-3', 'state': 'error', 'detail': 'OOM on Srv-2', 'updated_at': ''},
        ])
    if not os.path.exists(SERVER_STATE_FILE):
        write_json(SERVER_STATE_FILE, {
            'servers': [
                {
                    'id': 'srv-1', 'name': 'Srv-1', 'gpu_model': 'A5000', 'status': 'normal',
                    'gpus': [{'index': i, 'util': 60+i*5, 'mem_used': 16000+i*1000, 'mem_total': 24576, 'temp': 68+i*2, 'process': f'exp-{i:03d}'} for i in range(8)]
                },
                {
                    'id': 'srv-2', 'name': 'Srv-2', 'gpu_model': 'A5000', 'status': 'normal',
                    'gpus': [{'index': i, 'util': 30+i*8, 'mem_used': 8000+i*2000, 'mem_total': 24576, 'temp': 62+i*2, 'process': f'exp-{8+i:03d}'} for i in range(8)]
                },
                {
                    'id': 'srv-3', 'name': 'Srv-3', 'gpu_model': 'A6000', 'status': 'normal',
                    'gpus': [{'index': i, 'util': 70+i*3, 'mem_used': 30000+i*2000, 'mem_total': 49152, 'temp': 70+i, 'process': f'exp-{16+i:03d}'} for i in range(8)]
                },
                {
                    'id': 'srv-4', 'name': 'Srv-4', 'gpu_model': 'PRO 6000', 'status': 'normal',
                    'gpus': [{'index': i, 'util': 80+i*5, 'mem_used': 35000+i*3000, 'mem_total': 49152, 'temp': 66+i*3, 'process': f'exp-{24+i:03d}'} for i in range(4)]
                },
                {
                    'id': 'hpc', 'name': 'HPC', 'gpu_model': 'H200', 'status': 'normal',
                    'gpus': [{'index': i, 'util': 90+i, 'mem_used': 100000+i*5000, 'mem_total': 141120, 'temp': 60+i*2, 'process': 'exp-010'} for i in range(4)],
                    'jobs': [{'job_id': '18234', 'name': 'exp-010', 'runtime': '6h', 'wall_time': '24h'}]
                },
            ],
            'updated_at': ''
        })

    print("🎮 Pixel Office RPG backend running at http://127.0.0.1:19100")
    app.run(host='0.0.0.0', port=19100, debug=True)
