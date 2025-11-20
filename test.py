import requests
import pandas as pd

file_url = "https://twin-editor-mcp.s3.ap-southeast-2.amazonaws.com/twin-editor-mcp-data/message-media/1763529236034-otmwzxwtfa.xlsx"
r = requests.get(file_url)
r.raise_for_status()  # check for errors

with open("downloaded.xlsx", "wb") as f:
    f.write(r.content)

df = pd.read_excel("downloaded.xlsx")
print(df.head())
