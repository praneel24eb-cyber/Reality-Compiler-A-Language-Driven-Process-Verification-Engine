"""LLM Provider and API key configuration page."""

import os

import httpx
import streamlit as st

from ui.api_errors import request_error

BASE = os.getenv("API_URL", "http://127.0.0.1:8000")


def _get_active_provider() -> str:
    try:
        r = httpx.get(BASE + "/api/provider", timeout=6)
        return r.json().get("provider", "groq")
    except Exception:
        return "groq"


def _set_active_provider(provider: str) -> None:
    try:
        httpx.post(BASE + "/api/provider/select", json={"provider": provider}, timeout=6)
    except Exception:
        pass


def _status(provider: str) -> dict:
    endpoint = f"/api/{provider}/status"
    r = httpx.get(BASE + endpoint, timeout=8)
    r.raise_for_status()
    return r.json()


def connection_page() -> None:
    st.title("LLM Provider & API Key")
    st.write(
        "Configure your AI provider to power SOP analysis, verification, and canvas chat. "
        "Keys are held in backend memory only — never logged or written to disk unless set in `.env`."
    )

    current_provider = _get_active_provider()

    # Provider switcher
    provider_labels = {
        "groq": "Groq (Fast, Ultra-reliable, 8k TPM)",
        "gemini": "Google Gemini (1M TPM High Quota, 1M Context)",
    }
    selected_provider = st.radio(
        "Active LLM Provider",
        options=["groq", "gemini"],
        index=0 if current_provider == "groq" else 1,
        format_func=lambda p: provider_labels.get(p, p),
        horizontal=True,
    )

    if selected_provider != current_provider:
        _set_active_provider(selected_provider)
        st.session_state.pop("chosen_llm_model", None)
        st.rerun()

    provider_name = "Groq" if selected_provider == "groq" else "Google Gemini"
    key_url = "https://console.groq.com/keys" if selected_provider == "groq" else "https://aistudio.google.com/app/apikey"
    key_prefix = "gsk_" if selected_provider == "groq" else "AQ... or AIzaSy..."

    try:
        status = _status(selected_provider)
    except (httpx.HTTPError, ValueError) as exc:
        st.error(request_error(exc))
        return

    connected = status.get("connected", False)

    if connected:
        st.success(f"✓ {provider_name} active — backend is ready to analyse SOPs.")
        st.write("**Active model:**", status.get("model", "—"))
        st.divider()
    else:
        st.warning(f"No {provider_name} API key saved. Get a key at [{key_url}]({key_url}), paste below, and click **Save key**.")

    # ── Model selector ──
    model_options_list = status.get("models", [])
    model_options = {m["id"]: m.get("label", m["id"]) for m in model_options_list}
    if not model_options:
        if selected_provider == "groq":
            model_options = {"openai/gpt-oss-120b": "GPT-OSS 120B (Groq, recommended)", "openai/gpt-oss-20b": "GPT-OSS 20B (Groq, fast)"}
        else:
            model_options = {"gemini-3.8-flash": "Gemini 3.8 Flash (1M TPM)", "gemini-3.5-flash": "Gemini 3.5 Flash"}

    backend_model = status.get("model", list(model_options)[0])
    state_key = f"{selected_provider}_model"
    if state_key not in st.session_state:
        st.session_state[state_key] = backend_model

    ids = list(model_options)
    cur = st.session_state[state_key]
    default_idx = ids.index(cur) if cur in ids else 0
    chosen_model = st.selectbox(
        "Model",
        ids,
        index=default_idx,
        format_func=lambda mid: model_options.get(mid, mid),
        key=f"select_{selected_provider}_model",
    )
    st.session_state[state_key] = chosen_model

    # ── Key input ──
    with st.form(f"{selected_provider}_key_form", clear_on_submit=False):
        api_key = st.text_input(
            f"{provider_name} API key" + (" (leave blank to keep existing key)" if connected else ""),
            type="password",
            placeholder=f"{key_prefix}••••••••••••••••••••••••••••••••",
            help=f"Get your key at {key_url}",
        )
        col_save, col_clear = st.columns([2, 1])
        with col_save:
            save = st.form_submit_button("Save key", type="primary", use_container_width=True)
        with col_clear:
            clear = st.form_submit_button("Clear key", use_container_width=True)

    if save:
        key_to_send = api_key.strip()
        if not key_to_send and not connected:
            st.error(f"Paste your {provider_name} API key before saving.")
        else:
            try:
                payload: dict = {"model": chosen_model}
                if key_to_send:
                    payload["api_key"] = key_to_send
                r = httpx.post(BASE + f"/api/{selected_provider}/key", json=payload, timeout=15)
                r.raise_for_status()
                new_model = r.json().get("model", chosen_model)
                st.session_state[state_key] = new_model
                st.success(f"✓ Settings saved. {provider_name} model active: **{new_model}**")
                st.rerun()
            except httpx.HTTPStatusError as exc:
                st.error(f"Backend rejected the request: {exc.response.text[:400]}")
            except (httpx.HTTPError, ValueError) as exc:
                st.error(request_error(exc))

    if clear:
        try:
            r = httpx.request("DELETE", BASE + f"/api/{selected_provider}/key", timeout=10)
            r.raise_for_status()
            st.session_state.pop(state_key, None)
            st.info(f"{provider_name} key cleared from backend memory.")
            st.rerun()
        except (httpx.HTTPError, ValueError) as exc:
            st.error(request_error(exc))

    st.divider()

    st.caption(
        "💡 **Recommendation:**\n"
        "- **Groq (`openai/gpt-oss-120b`):** Ultra-fast inference with no 503 errors. Combined with our text cleaning, 8 pages uses only ~3,100 tokens, well under the 8,000 TPM limit!\n"
        "- **Google Gemini:** 1,000,000 TPM limit for massive documents (spikes in global Google demand may occasionally return 503)."
    )
