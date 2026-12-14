import { FileText, Search, Send, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { api } from '../lib/api';
import type { DocumentItem, RetrievedChunk } from '../lib/types';

export function DocumentsView() {
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [selectedDoc, setSelectedDoc] = useState<DocumentItem | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [sources, setSources] = useState<RetrievedChunk[]>([]);
  const [summarizing, setSummarizing] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<RetrievedChunk[]>([]);
  const [searching, setSearching] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    loadDocuments();
  }, []);

  async function loadDocuments() {
    try {
      const res = await api.request<{ documents: DocumentItem[] }>('/api/documents');
      setDocuments(res.documents);
      if (selectedDoc) {
        const refreshed = res.documents.find((d) => d.id === selectedDoc.id) || null;
        setSelectedDoc(refreshed);
      } else if (res.documents.length > 0) {
        setSelectedDoc(res.documents[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load documents.');
    }
  }

  async function handleFileUpload(file: File) {
    setError(null);
    setUploading(true);
    try {
      const res = await api.uploadFile<{ document: DocumentItem }>('/api/documents/upload', file);
      await loadDocuments();
      setSelectedDoc(res.document);
      setAnswer(null);
      setSources([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFileUpload(file);
  }

  async function handleAsk(e: FormEvent) {
    e.preventDefault();
    if (!selectedDoc || !question.trim()) return;
    setAsking(true);
    setError(null);
    try {
      const res = await api.request<{ answer: string; sources: RetrievedChunk[] }>(
        `/api/documents/${selectedDoc.id}/ask`,
        {
          method: 'POST',
          body: JSON.stringify({ question: question.trim() }),
        }
      );
      setAnswer(res.answer);
      setSources(res.sources);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to query document.');
    } finally {
      setAsking(false);
    }
  }

  async function handleSummarize(doc: DocumentItem) {
    setSummarizing(true);
    setError(null);
    try {
      const res = await api.request<{ document: DocumentItem }>(`/api/documents/${doc.id}/summarize`, {
        method: 'POST',
      });
      setSelectedDoc(res.document);
      await loadDocuments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to summarize document.');
    } finally {
      setSummarizing(false);
    }
  }

  async function handleSemanticSearch(e: FormEvent) {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    setError(null);
    try {
      const res = await api.request<{ results: RetrievedChunk[] }>(
        `/api/documents/search?q=${encodeURIComponent(searchQuery.trim())}`
      );
      setSearchResults(res.results);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Semantic search failed.');
    } finally {
      setSearching(false);
    }
  }

  async function deleteDocument(id: number) {
    try {
      await api.request(`/api/documents/${id}`, { method: 'DELETE' });
      if (selectedDoc?.id === id) {
        setSelectedDoc(null);
        setAnswer(null);
        setSources([]);
      }
      await loadDocuments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete document.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-semibold">Document Intelligence (RAG)</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Upload PDF or TXT documents for private chunking, Gemini embeddings, semantic search, and grounded Q&A.
          </p>
        </div>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium whitespace-nowrap self-start disabled:opacity-60"
        >
          <Upload className="w-4 h-4" />
          <span>{uploading ? 'Processing...' : 'Upload PDF / TXT'}</span>
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.txt,application/pdf,text/plain"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleFileUpload(file);
            e.target.value = '';
          }}
        />
      </div>

      {/* Drag and drop zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={onDrop}
        className={`p-6 rounded-xl border border-dashed text-center transition-colors ${
          dragActive
            ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-950/20'
            : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
        }`}
      >
        <Upload className="w-5 h-5 text-slate-400 mx-auto mb-2" />
        <p className="text-sm font-medium">
          {uploading ? 'Extracting text, chunking, and embedding...' : 'Drop a PDF or TXT document here'}
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Max 10 MB · Strict per-user retrieval isolation
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="grid lg:grid-cols-[320px_1fr] gap-6">
        {/* Document List */}
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-display text-sm font-semibold">Your Documents ({documents.length})</h2>
          </div>

          {documents.length === 0 ? (
            <div className="p-8 text-center">
              <FileText className="w-6 h-6 text-slate-400 mx-auto mb-2" />
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No documents uploaded yet.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {documents.map((doc) => (
                <li
                  key={doc.id}
                  className={`p-3.5 flex items-start justify-between gap-2 cursor-pointer transition-colors ${
                    selectedDoc?.id === doc.id
                      ? 'bg-slate-100 dark:bg-slate-800/80'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                  onClick={() => {
                    setSelectedDoc(doc);
                    setAnswer(null);
                    setSources([]);
                  }}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{doc.original_name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      {doc.status} · {doc.chunk_count} chunks · {(doc.size_bytes / 1024).toFixed(1)} KB
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteDocument(doc.id);
                    }}
                    aria-label={`Delete ${doc.original_name}`}
                    className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Ask & Summary Panel */}
        <div className="space-y-5">
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            {!selectedDoc ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
                Select or upload a document to inspect its summary and ask grounded questions.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <h2 className="font-display text-base font-semibold">{selectedDoc.original_name}</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      Status: {selectedDoc.status} · {selectedDoc.extracted_chars} characters · {selectedDoc.chunk_count} chunks
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSummarize(selectedDoc)}
                    disabled={summarizing || selectedDoc.chunk_count === 0}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                  >
                    {summarizing ? 'Summarizing...' : 'Regenerate Summary'}
                  </button>
                </div>

                {selectedDoc.error_message && (
                  <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300">
                    {selectedDoc.error_message}
                  </div>
                )}

                {selectedDoc.summary && (
                  <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Document Summary</p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 whitespace-pre-wrap leading-relaxed">
                      {selectedDoc.summary}
                    </p>
                  </div>
                )}

                <form onSubmit={handleAsk} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    placeholder={`Ask a question about ${selectedDoc.original_name}...`}
                    className="flex-1 px-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="submit"
                    disabled={asking || !question.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium disabled:opacity-50 whitespace-nowrap"
                  >
                    <span>{asking ? 'Querying...' : 'Ask'}</span>
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </form>

                {answer && (
                  <div className="space-y-3 pt-2">
                    <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm whitespace-pre-wrap leading-relaxed">
                      {answer}
                    </div>
                    {sources.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                          Source Excerpts
                        </p>
                        {sources.map((src) => (
                          <div
                            key={src.id}
                            className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400"
                          >
                            <p className="font-medium text-slate-800 dark:text-slate-200 mb-1 tabular-nums">
                              {src.document_name} · Chunk #{src.chunk_index + 1} · Relevance {src.score}
                            </p>
                            <p className="line-clamp-3">{src.content}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Semantic Search across all user documents */}
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h3 className="font-display text-sm font-semibold">Semantic Search Across All Documents</h3>
            <form onSubmit={handleSemanticSearch} className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search concepts across all uploaded PDFs & TXT files..."
                  className="w-full pl-8 pr-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                />
              </div>
              <button
                type="submit"
                disabled={searching}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {searching ? 'Searching...' : 'Search'}
              </button>
            </form>

            {searchResults.length > 0 && (
              <div className="space-y-2 pt-2">
                {searchResults.map((chunk) => (
                  <div
                    key={chunk.id}
                    className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs space-y-1"
                  >
                    <p className="font-medium tabular-nums">
                      {chunk.document_name} · Chunk #{chunk.chunk_index + 1} · Score {chunk.score}
                    </p>
                    <p className="text-slate-600 dark:text-slate-400">{chunk.content}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
