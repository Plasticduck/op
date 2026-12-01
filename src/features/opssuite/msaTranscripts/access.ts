// Who can open MSA Transcripts (pre-launch). The recordings carry customer names and
// staff side talk. The same list is msa_transcripts_reader() in migration 0269 (the
// database's own check) and READERS in the msa-transcripts-sync function: change all
// three together. A super admin page grant opens it for one more person.
export const MSA_TRANSCRIPT_EMAILS = ['kevan@washlyfe.com']
