"""Bounded retries for collection from approved weather providers."""
import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry


def weather_session():
    session = requests.Session()
    policy = Retry(total=2, connect=2, read=2, status=2, backoff_factor=0.5, backoff_max=6,
                   status_forcelist=(408, 429, 500, 502, 503, 504), allowed_methods={"GET"},
                   respect_retry_after_header=False)
    session.mount("https://", HTTPAdapter(max_retries=policy))
    return session
